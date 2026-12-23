"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowClockwise,
  ArrowSquareOut,
  DownloadSimple,
  CaretRight,
  CaretDown,
  Bank,
  Users,
  HandCoins,
  Percent,
  CloudArrowUp,
  FileCsv,
  CheckCircle,
  WarningCircle,
  Receipt,
  ShoppingCart,
  GearSix,
  FloppyDisk,
  Lightning,
  Key,
  Globe,
  Copy,
  Check,
  Clock,
  XCircle,
  X,
  MagnifyingGlass,
  Crown,
  ChatDots,
  ShoppingBag,
  Trash,
  Gift,
  BookOpenText,
  ShieldWarning,
} from "@phosphor-icons/react";
import design from "./admin-users.module.css";
import { type AdminUserItem, type AdminKPIStats, isHqvTestWithdrawal } from "@/lib/auth/admin";
import {
  type CashbackBoosterSettings,
  DEFAULT_BOOSTER_SETTINGS,
} from "@/lib/deals/cashback-booster-types";
import { DEFAULT_REFERRAL_SETTINGS, type ReferralSettings } from "@/lib/referral/types";
import { escapeCsvCell } from "@/lib/referral/csv";
import {
  AdminLedgerTab,
  AdminReferralSettingsCard,
  AdminReferralsTab,
} from "./admin-referral-ledger";
import { AdminTrackingTab } from "./admin-tracking-tab";
import { AdminSecurityTab } from "./admin-security-tab";
import AdminThemeSettingsCard from "./admin-theme-settings-card";
import AdminMusicSettingsCard from "./admin-music-settings-card";
import AdminFacebookAutoPostCard from "./admin-facebook-autopost-card";
import AdminZaloBotCard from "./admin-zalo-bot-card";
import {
  DEFAULT_SITE_THEME_SETTINGS,
  type SiteMusicSettings,
  type SiteThemeId,
  type SiteThemeSettings,
} from "@/lib/theme/site-theme-types";
import { isSyntheticTestOrder, parseShopeeConversionReport } from "@/lib/deals/shopee-import";
import {
  extractShopeeCompletedDateKey,
  extractShopeeCompletedLabel,
  reconcilePayoutOrders,
  toVnDateKey,
} from "@/lib/deals/shopee-payout";

function formatVnd(amount: number) {
  return (amount || 0).toLocaleString("vi-VN") + "đ";
}

function formatAdminOrderNote(note?: string | null, status?: string): string | null {
  if (status !== "rejected") return null;
  const raw = String(note || "").trim();
  if (!raw || /^đồng bộ từ (riohub|báo cáo)/i.test(raw)) return null;
  return raw;
}

function formatDate(iso: string) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatDateShort(iso: string) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatSyncTimeShort(value: string | number | null | undefined): string {
  if (!value) return "";
  try {
    const d = typeof value === "number" ? new Date(value) : new Date(value);
    if (isNaN(d.getTime())) return "";
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec >= 0 && diffSec < 60) return "Vừa xong";
    const nowDay = new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const targetDay = d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    if (nowDay === targetDay) {
      return d.toLocaleTimeString("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
      });
    }
    return d.toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
    });
  } catch {
    return "";
  }
}

// Tạo danh sách trang thông minh với dấu ba chấm
function getPageNumbers(current: number, total: number): (number | string)[] {
  if (total <= 5) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 3) {
    return [1, 2, 3, 4, "...", total];
  }
  if (current >= total - 2) {
    return [1, "...", total - 3, total - 2, total - 1, total];
  }
  return [1, "...", current - 1, current, current + 1, "...", total];
}

// Map tên ngân hàng sang mã VietQR
function getVietQrBankCode(bankName: string): string {
  const b = bankName.toUpperCase();
  if (b.includes("MB")) return "MB";
  if (b.includes("VIETCOMBANK") || b.includes("VCB")) return "VCB";
  if (b.includes("TECHCOMBANK") || b.includes("TCB")) return "TCB";
  if (b.includes("VIETINBANK") || b.includes("CTG") || b.includes("ICB")) return "ICB";
  if (b.includes("BIDV")) return "BIDV";
  if (b.includes("ACB")) return "ACB";
  if (b.includes("VPBANK") || b.includes("VPB")) return "VPB";
  if (b.includes("TPBANK") || b.includes("TPB")) return "TPB";
  if (b.includes("AGRIBANK") || b.includes("VBA")) return "VBA";
  if (b.includes("SACOMBANK") || b.includes("STB")) return "STB";
  if (b.includes("VIB")) return "VIB";
  if (b.includes("HDBANK") || b.includes("HDB")) return "HDB";
  if (b.includes("SHB")) return "SHB";
  if (b.includes("MSB")) return "MSB";
  if (b.includes("OCB")) return "OCB";
  if (b.includes("SEABANK")) return "SEAB";
  if (b.includes("LPBANK")) return "LPB";
  return "MB";
}

// Hàm hỗ trợ hòa trộn các điều chỉnh số dư vừa lưu vào danh sách người dùng
function applyLocalBalanceOverrides(usersList: AdminUserItem[]): AdminUserItem[] {
  if (typeof window === "undefined") return usersList;
  try {
    const raw = localStorage.getItem("dealhoan_admin_balance_overrides");
    if (!raw) return usersList;
    const map = JSON.parse(raw);
    const now = Date.now();
    return usersList.map((u) => {
      const ov = map[u.id];
      if (ov && now - ov.updatedAt < 24 * 3600 * 1000) {
        const balance = typeof ov.balance === "number" ? ov.balance : u.balance;
        const totalWithdrawn = u.totalWithdrawn;
        const pendingBalance = typeof ov.pendingBalance === "number" ? ov.pendingBalance : u.pendingBalance;
        return {
          ...u,
          balance,
          pendingBalance,
          totalWithdrawn,
          totalEarned: balance + totalWithdrawn,
        };
      }
      return u;
    });
  } catch {
    return usersList;
  }
}

export interface AdminWithdrawalRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  userRefCode: string;
  amount: number;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  status: "pending" | "completed" | "rejected";
  note: string | null;
  createdAt: string;
  updatedAt?: string;
}

export default function AdminUsersClient({
  initialUsers,
  initialStats,
  isInitialRealData,
  initialTab = "users",
}: {
  initialUsers: AdminUserItem[];
  initialStats: AdminKPIStats;
  isInitialRealData: boolean;
  initialTab?:
    | "users"
    | "withdrawals"
    | "referrals"
    | "ledger"
    | "tracking"
    | "security"
    | "settings"
    | "sync"
    | "import";
}) {
  const [users, setUsers] = useState<AdminUserItem[]>(() => applyLocalBalanceOverrides(initialUsers));
  const [stats, setStats] = useState<AdminKPIStats>(initialStats);
  const [isRealData, setIsRealData] = useState<boolean>(isInitialRealData);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Tab điều hướng: users, withdrawals, referrals, ledger (gồm Sổ cái + Tracking Click & Đơn), settings, sync
  const [ledgerSubTab, setLedgerSubTab] = useState<"ledger" | "tracking">(() => {
    if (typeof window !== "undefined") {
      const t = new URLSearchParams(window.location.search).get("tab");
      if (t === "tracking" || t === "clicks" || t === "audit" || t === "logs" || t === "nhat-ky") {
        return "tracking";
      }
    }
    return initialTab === "tracking" ? "tracking" : "ledger";
  });

  const [activeTab, setActiveTab] = useState<
    "users" | "withdrawals" | "referrals" | "ledger" | "security" | "settings" | "sync" | "import"
  >(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      const t = p.get("tab");
      if (t === "sync" || t === "import" || t === "shopee") return "sync";
      if (t === "settings") return "settings";
      if (t === "security" || t === "bao-mat") return "security";
      if (t === "withdrawals" || t === "rut-tien") return "withdrawals";
      if (t === "referrals" || t === "gioi-thieu") return "referrals";
      if (t === "ledger" || t === "so-cai" || t === "audit" || t === "logs" || t === "nhat-ky" || t === "tracking" || t === "clicks") return "ledger";
    }
    if (initialTab === "import") return "sync";
    if (initialTab === "tracking") return "ledger";
    return initialTab;
  });

  // State quản lý danh sách yêu cầu rút tiền toàn hệ thống
  const [allWithdrawals, setAllWithdrawals] = useState<AdminWithdrawalRecord[]>([]);
  const [loadingAllWithdrawals, setLoadingAllWithdrawals] = useState(false);
  const [withdrawalFilter, setWithdrawalFilter] = useState<"all" | "pending" | "completed" | "rejected">("pending");
  const [withdrawalSearch, setWithdrawalSearch] = useState("");
  const [copiedSTK, setCopiedSTK] = useState<string | null>(null);
  const [approvingWithdrawalId, setApprovingWithdrawalId] = useState<string | null>(null);
  const [qrWithdrawal, setQrWithdrawal] = useState<{
    id: string;
    amount: number;
    bankName: string;
    bankAccountNo: string;
    bankAccountName: string;
    refCode?: string;
  } | null>(null);

  const [boosterSettings, setBoosterSettings] = useState<CashbackBoosterSettings>(DEFAULT_BOOSTER_SETTINGS);
  const [referralSettings, setReferralSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [siteTheme, setSiteTheme] = useState<SiteThemeSettings>(DEFAULT_SITE_THEME_SETTINGS);
  const [savingTheme, setSavingTheme] = useState(false);
  const [savingMusic, setSavingMusic] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // State tự động đồng bộ qua Cookie Shopee (Auto-Pilot 24/7)
  const [shopeeCookie, setShopeeCookie] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("dealhoan_shopee_cookie") || "";
    }
    return "";
  });
  const [isSyncingShopee, setIsSyncingShopee] = useState(false);
  const [accesstradeToken, setAccesstradeToken] = useState("");
  const [isSavingAtToken, setIsSavingAtToken] = useState(false);
  const [atTokenResult, setAtTokenResult] = useState<{ success: boolean; message: string } | null>(null);
  const [shopeeAppId, setShopeeAppId] = useState("");
  const [shopeeSecret, setShopeeSecret] = useState("");
  const [isSavingOpenApi, setIsSavingOpenApi] = useState(false);
  const [hasShopeeOpenApi, setHasShopeeOpenApi] = useState(false);
  const [openApiResult, setOpenApiResult] = useState<{ success: boolean; message: string } | null>(null);
  const [xtraUrls, setXtraUrls] = useState("");
  const [xtraCommission, setXtraCommission] = useState("70");
  const [isImportingXtra, setIsImportingXtra] = useState(false);
  const [curatedXtraList, setCuratedXtraList] = useState<any[]>([]);
  const [xtraImportResult, setXtraImportResult] = useState<{ success: boolean; message: string } | null>(null);
  const [shopeeSyncResult, setShopeeSyncResult] = useState<{
    success: boolean;
    message: string;
    details?: {
      totalOrdersFound?: number;
      successCount?: number;
      matchedUsersCount?: number;
      totalCashback?: number;
    };
  } | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState<string | null>(null);
  const [recentSyncedOrders, setRecentSyncedOrders] = useState<Array<{
    orderId: string;
    platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
    subId: string;
    userId: string;
    productName: string;
    orderValue: number;
    commissionAmount: number;
    cashbackAmount: number;
    status: "pending" | "completed" | "rejected";
    orderedAt?: string;
    confirmedAt?: string;
    completedAt?: string;
    note?: string;
  }>>([]);
  const [payoutFromDate, setPayoutFromDate] = useState("");
  const [payoutToDate, setPayoutToDate] = useState("");
  const [payoutDateField, setPayoutDateField] = useState<"completedAt" | "orderedAt">("completedAt");
  const [platformFilter, setPlatformFilter] = useState<"all" | "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada">("all");
  const [showPlatformBreakdown, setShowPlatformBreakdown] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState<"all" | "pending" | "completed" | "rejected">("all");
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [isSettlingOrders, setIsSettlingOrders] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [orderAudit, setOrderAudit] = useState<{
    totalScanned: number;
    inflatedCount: number;
    warningCount: number;
    totalOvercredited: number;
    anomalies: Array<{
      orderId: string;
      platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
      userId: string;
      userEmail?: string;
      userName?: string;
      productName: string;
      status: "pending" | "completed" | "rejected";
      orderedAt: string | null;
      orderValue: number;
      commissionAmount: number;
      cashbackAmount: number;
      commissionRatePercent: number;
      anomalyType: "inflated_1000x" | "cashback_exceeds_net" | "high_rate_warning";
      reason: string;
      autoFixable: boolean;
      suggestedCommission: number | null;
      suggestedCashback: number | null;
      overcreditedCashback: number;
      walletBalance: number;
      walletPendingBalance: number;
      walletTotalWithdrawn: number;
      canAbsorbAdjustment: boolean;
    }>;
  } | null>(null);
  const [isAuditingOrders, setIsAuditingOrders] = useState(false);
  const [isFixingAnomalies, setIsFixingAnomalies] = useState(false);
  const [auditFixResult, setAuditFixResult] = useState<{ success: boolean; message: string } | null>(null);

  // Lọc sạch đơn test giả lập, bỏ các đơn 0đ (không phát sinh hoa hồng/tiền hoàn) và khử trùng theo (sàn + mã đơn)
  const filteredRecentSyncedOrders = useMemo(() => {
    const dedupMap = new Map<string, (typeof recentSyncedOrders)[number]>();
    for (const ord of recentSyncedOrders) {
      if (isSyntheticTestOrder(ord)) continue;
      const comm = Number(ord.commissionAmount) || 0;
      const cash = Number(ord.cashbackAmount) || 0;
      if (comm <= 0 && cash <= 0) continue;
      const plat = ord.platform || "Shopee";
      const key = `${plat}:${String(ord.orderId || "").trim().toUpperCase()}`;
      if (ord.orderId && !dedupMap.has(key)) {
        dedupMap.set(key, { ...ord, platform: plat });
      }
    }
    return Array.from(dedupMap.values()).sort((a, b) => {
      const ta = a.orderedAt ? new Date(a.orderedAt).getTime() : 0;
      const tb = b.orderedAt ? new Date(b.orderedAt).getTime() : 0;
      return (isNaN(tb) ? 0 : tb) - (isNaN(ta) ? 0 : ta);
    });
  }, [recentSyncedOrders]);

  const platformScopedOrders = useMemo(() => {
    if (platformFilter === "all") return filteredRecentSyncedOrders;
    return filteredRecentSyncedOrders.filter((ord) => ord.platform === platformFilter);
  }, [filteredRecentSyncedOrders, platformFilter]);

  // Tính toán số dư tổng của hệ thống DealHoàn và khoản DealHoàn nhận lại sau đối soát
  const financialStats = useMemo(() => {
    const orders = platformScopedOrders;
    const userPercent = (boosterSettings.userCashbackPercent ?? 88) / 100;
    let totalCommission = 0;
    let completedCommission = 0;
    let pendingCommission = 0;
    let totalNetCommission = 0;
    let totalCustomerCashback = 0;
    let completedCustomerCashback = 0;
    let pendingCustomerCashback = 0;

    if (orders.length > 0) {
      for (const ord of orders) {
        const comm = Number(ord.commissionAmount) || 0;
        const netComm = Math.round(comm * 0.89);
        // Tiền hoàn thực tế cho khách luôn tính chuẩn trên hoa hồng Net sau thuế (89%):
        const cash = Math.round(netComm * userPercent);

        totalCommission += comm;
        totalNetCommission += netComm;
        totalCustomerCashback += cash;
        if (ord.status === "completed") {
          completedCommission += comm;
          completedCustomerCashback += cash;
        } else if (ord.status === "pending") {
          pendingCommission += comm;
          pendingCustomerCashback += cash;
        }
      }
    } else if (platformFilter === "all") {
      totalCommission = stats.totalCommission || 0;
      totalNetCommission = Math.round(totalCommission * 0.89);
      completedCommission = stats.totalCompletedCommission || 0;
      pendingCommission = stats.totalPendingCommission || 0;
      totalCustomerCashback = Math.round(totalNetCommission * userPercent);
      completedCustomerCashback = Math.round((stats.totalBalance || 0) * 0.89);
      pendingCustomerCashback = Math.round((stats.totalPendingBalance || 0) * 0.89);
    }

    const realDealHoanProfit = Math.max(0, totalNetCommission - totalCustomerCashback);
    const dealHoanCompletedProfit = Math.max(0, Math.round(completedCommission * 0.89) - completedCustomerCashback);
    const dealHoanPendingProfit = Math.max(0, Math.round(pendingCommission * 0.89) - pendingCustomerCashback);

    // Tổng tiền khách đã rút thành công qua ngân hàng
    const totalWithdrawn = stats.totalWithdrawn || 0;

    // Số dư quỹ tiền thực tế của hệ thống DealHoàn:
    // Tiền sàn thanh toán - Tiền DealHoàn đã chi trả rút
    const systemCashBalance = Math.round(completedCommission * 0.89) - totalWithdrawn;
    const systemNetReserve = systemCashBalance - (stats.totalBalance || 0);

    return {
      totalCommission,
      completedCommission,
      pendingCommission,
      totalNetCommission,
      totalCustomerCashback,
      completedCustomerCashback,
      pendingCustomerCashback,
      totalCashback: totalCustomerCashback,
      completedCashback: completedCustomerCashback,
      pendingCashback: pendingCustomerCashback,
      realDealHoanProfit,
      dealHoanTotalProfit: realDealHoanProfit,
      dealHoanCompletedProfit,
      dealHoanPendingProfit,
      totalWithdrawn,
      systemCashBalance,
      systemNetReserve,
    };
  }, [platformScopedOrders, platformFilter, stats, boosterSettings.userCashbackPercent]);

  // Bóc tách số tiền theo từng sàn (Shopee, ShopeeFood, TikTok Shop, Lazada)
  const platformBreakdownStats = useMemo(() => {
    const userPercent = (boosterSettings.userCashbackPercent ?? 88) / 100;
    const platforms = [
      { key: "Shopee" as const, dot: "bg-orange-500" },
      { key: "ShopeeFood" as const, dot: "bg-rose-500" },
      { key: "TikTok Shop" as const, dot: "bg-stone-900" },
      { key: "Lazada" as const, dot: "bg-violet-600" },
    ];
    const buckets = new Map<
      "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada",
      {
        orderCount: number;
        totalCommission: number;
        totalNetCommission: number;
        totalCustomerCashback: number;
        profit: number;
      }
    >();
    for (const p of platforms) {
      buckets.set(p.key, {
        orderCount: 0,
        totalCommission: 0,
        totalNetCommission: 0,
        totalCustomerCashback: 0,
        profit: 0,
      });
    }
    for (const ord of filteredRecentSyncedOrders) {
      const key = ord.platform || "Shopee";
      const bucket = buckets.get(key);
      if (!bucket) continue;
      const comm = Number(ord.commissionAmount) || 0;
      const netComm = Math.round(comm * 0.89);
      const cash = Math.round(netComm * userPercent);
      bucket.orderCount += 1;
      bucket.totalCommission += comm;
      bucket.totalNetCommission += netComm;
      bucket.totalCustomerCashback += cash;
      bucket.profit += Math.max(0, netComm - cash);
    }
    return platforms.map((p) => ({
      ...p,
      ...(buckets.get(p.key) || {
        orderCount: 0,
        totalCommission: 0,
        totalNetCommission: 0,
        totalCustomerCashback: 0,
        profit: 0,
      }),
    }));
  }, [filteredRecentSyncedOrders, boosterSettings.userCashbackPercent]);

  // Danh sách đơn đã lọc theo sàn, trạng thái & khoảng ngày đối soát
  const displayedSyncedOrders = useMemo(() => {
    return platformScopedOrders.filter((ord) => {
      if (orderStatusFilter !== "all" && ord.status !== orderStatusFilter) return false;
      if (payoutFromDate || payoutToDate) {
        const key =
          payoutDateField === "completedAt"
            ? extractShopeeCompletedDateKey(ord)
            : toVnDateKey(ord.orderedAt);
        if (!key) return false;
        if (payoutFromDate && key < payoutFromDate) return false;
        if (payoutToDate && key > payoutToDate) return false;
      }
      return true;
    });
  }, [platformScopedOrders, orderStatusFilter, payoutFromDate, payoutToDate, payoutDateField]);

  // Tổng hợp tiền khả dụng theo từng user cho đợt giải ngân đang chọn (ưu tiên checkbox tay nếu có, ngược lại theo bộ lọc sàn & ngày)
  const payoutReconciliation = useMemo(() => {
    const selectedSet = new Set(selectedOrderIds.map((id) => id.trim().toUpperCase()));
    if (selectedSet.size > 0) {
      const manualPool = platformScopedOrders.filter((ord) =>
        selectedSet.has(String(ord.orderId || "").trim().toUpperCase())
      );
      return reconcilePayoutOrders(manualPool, {
        userCashbackPercent: boosterSettings.userCashbackPercent,
        onlyPending: true,
      });
    }
    return reconcilePayoutOrders(platformScopedOrders, {
      userCashbackPercent: boosterSettings.userCashbackPercent,
      fromDate: payoutFromDate,
      toDate: payoutToDate,
      dateField: payoutDateField,
      onlyPending: true,
    });
  }, [
    platformScopedOrders,
    selectedOrderIds,
    boosterSettings.userCashbackPercent,
    payoutFromDate,
    payoutToDate,
    payoutDateField,
  ]);

  const [showCookieGuide, setShowCookieGuide] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isUploadingCsv, setIsUploadingCsv] = useState(false);
  const [isSyncingLazada, setIsSyncingLazada] = useState(false);
  const [lazadaSyncResult, setLazadaSyncResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [isSyncingTikTok, setIsSyncingTikTok] = useState(false);
  const [tikTokSyncResult, setTikTokSyncResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [showManualSync, setShowManualSync] = useState(false);
  const [foodJsonText, setFoodJsonText] = useState("");
  const [isSyncingFoodJson, setIsSyncingFoodJson] = useState(false);
  const [extSyncStatus, setExtSyncStatus] = useState<{
    installed: boolean;
    syncing: boolean;
    intervalMinutes: number;
    status: string;
    lastSyncAt: string | null;
    lastMessage: string;
    nextAlarmAt: number | null;
  } | null>(null);
  const [isTriggeringExtSync, setIsTriggeringExtSync] = useState(false);
  const [extSyncResult, setExtSyncResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const extSyncReqRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const pingExtension = () => {
      window.postMessage({ source: "dealhoan-admin-page", type: "DH_EXT_PING" }, window.location.origin);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const msg = event.data as {
        source?: string;
        type?: string;
        requestId?: string;
        data?: {
          ok?: boolean;
          syncing?: boolean;
          message?: string;
          nextAlarmAt?: number | null;
          config?: { intervalMinutes?: number };
          state?: { status?: string; lastSyncAt?: string | null; lastMessage?: string };
        };
      };
      if (!msg || msg.source !== "dealhoan-sync-ext") return;

      if (msg.type === "DH_EXT_STATUS" && msg.data?.ok) {
        setExtSyncStatus({
          installed: true,
          syncing: Boolean(msg.data.syncing),
          intervalMinutes: Number(msg.data.config?.intervalMinutes ?? 30),
          status: String(msg.data.state?.status || "idle"),
          lastSyncAt: msg.data.state?.lastSyncAt || null,
          lastMessage: String(msg.data.state?.lastMessage || ""),
          nextAlarmAt: typeof msg.data.nextAlarmAt === "number" ? msg.data.nextAlarmAt : null,
        });
        return;
      }

      if (msg.type === "DH_EXT_SYNC_RESULT" && (!extSyncReqRef.current || msg.requestId === extSyncReqRef.current)) {
        extSyncReqRef.current = null;
        setIsTriggeringExtSync(false);
        const ok = Boolean(msg.data?.ok);
        const message = String(
          msg.data?.message ||
            (ok ? "Đã đồng bộ Shopee + ShopeeFood thành công." : "Đồng bộ qua Extension thất bại.")
        );
        setExtSyncResult({ success: ok, message });
        setToastMsg(ok ? `✓ ${message}` : `⚠️ ${message}`);
        setTimeout(() => setToastMsg(null), 4500);
        if (ok) {
          void Promise.allSettled([reloadUsers(), loadShopeeSyncConfig()]);
        }
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        pingExtension();
      }
    };

    window.addEventListener("message", onMessage);
    window.addEventListener("focus", pingExtension);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    pingExtension();
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("focus", pingExtension);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, []);

  const handleTriggerExtSync = () => {
    if (typeof window === "undefined" || isTriggeringExtSync) return;
    const reqId = `ext_${Date.now()}`;
    extSyncReqRef.current = reqId;
    setIsTriggeringExtSync(true);
    setExtSyncResult(null);
    window.postMessage(
      { source: "dealhoan-admin-page", type: "DH_EXT_SYNC_NOW", requestId: reqId },
      window.location.origin
    );
    setTimeout(() => {
      if (extSyncReqRef.current === reqId) {
        extSyncReqRef.current = null;
        setIsTriggeringExtSync(false);
      }
    }, 90_000);
  };
  const [foodSyncResult, setFoodSyncResult] = useState<{
    success: boolean;
    message: string;
    unmatchedOrders?: Array<{
      orderId: string;
      subId: string;
      productName: string;
      commissionAmount: number;
      orderedAt?: string;
    }>;
    failedOrders?: Array<{
      orderId: string;
      subId: string;
      productName: string;
      commissionAmount: number;
      error: string;
    }>;
  } | null>(null);

  const openShopeeFoodReportTab = () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const startSec = nowSec - 30 * 86400;
    const url = `https://affiliate.shopee.vn/api/v3/report/list?version=1&tenant=2&purchase_time_s=${startSec}&purchase_time_e=${nowSec}&page_num=1&page=1&page_size=100`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleSyncFoodJson = async () => {
    const trimmed = foodJsonText.trim();
    if (!trimmed) {
      setFoodSyncResult({
        success: false,
        message: "Hãy dán nội dung JSON từ link báo cáo ShopeeFood (tenant=2).",
      });
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      setFoodSyncResult({
        success: false,
        message: "Nội dung dán chưa phải JSON hợp lệ (hãy Ctrl+A → Ctrl+C toàn bộ trang báo cáo).",
      });
      return;
    }

    const dataObj = parsed?.data as Record<string, unknown> | undefined;
    const rawList = Array.isArray(parsed)
      ? parsed
      : Array.isArray(dataObj?.list)
        ? dataObj.list
        : Array.isArray(parsed?.list)
          ? parsed.list
          : null;

    if (rawList && rawList.length === 0) {
      setFoodSyncResult({
        success: true,
        message: "Shopee trả về 0 đơn ShopeeFood (list rỗng) trong 30 ngày qua.",
      });
      return;
    }

    setIsSyncingFoodJson(true);
    setFoodSyncResult(null);
    try {
      const res = await fetch("/api/admin/shopee/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAdminFetchHeaders(),
        },
        body: JSON.stringify({ shopeeFoodReport: parsed }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const msg = String(data.message || `Đã nạp ${data.importedCount ?? 0} đơn ShopeeFood.`);
        setFoodSyncResult({
          success: true,
          message: msg,
          unmatchedOrders: Array.isArray(data.unmatchedOrders) ? data.unmatchedOrders : [],
          failedOrders: Array.isArray(data.failedOrders) ? data.failedOrders : [],
        });
        setToastMsg(`✓ ${msg}`);
        setTimeout(() => setToastMsg(null), 4000);
        setFoodJsonText("");
        void Promise.allSettled([reloadUsers(), loadShopeeSyncConfig()]);
      } else {
        const errText = String(data.error || "Không thể nạp JSON ShopeeFood.");
        setFoodSyncResult({ success: false, message: errText });
        setToastMsg(`⚠️ ${errText}`);
        setTimeout(() => setToastMsg(null), 4000);
      }
    } catch {
      setFoodSyncResult({
        success: false,
        message: "Lỗi kết nối máy chủ khi nạp JSON ShopeeFood.",
      });
    } finally {
      setIsSyncingFoodJson(false);
    }
  };
  const [csvUploadProgress, setCsvUploadProgress] = useState<string | null>(null);
  const [csvUploadResult, setCsvUploadResult] = useState<{
    success: boolean;
    message: string;
    unmatchedOrders?: Array<{
      orderId: string;
      subId: string;
      productName: string;
      commissionAmount: number;
      orderedAt?: string;
    }>;
    failedOrders?: Array<{
      orderId: string;
      subId: string;
      productName: string;
      commissionAmount: number;
      error: string;
    }>;
  } | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingCsv(true);
      setCsvUploadProgress("Đang đọc file báo cáo...");
      setCsvUploadResult(null);

      const text = await file.text();
      if (!text.trim()) {
        setCsvUploadResult({ success: false, message: "File báo cáo rỗng, không có dữ liệu đơn hàng." });
        return;
      }
      if (text.includes("\u0000")) {
        setCsvUploadResult({
          success: false,
          message: "File không phải định dạng CSV/JSON văn bản hợp lệ (có thể là file Excel nhị phân .xlsx). Vui lòng tải file CSV hoặc JSON ShopeeFood từ Shopee Affiliate.",
        });
        return;
      }

      // Parse CSV hoặc JSON ShopeeFood (tenant=2) ngay trên trình duyệt để gửi theo từng lô nhỏ,
      // tránh lỗi vượt giới hạn dung lượng 4.5MB hoặc timeout serverless gây "Failed to fetch"
      const report = parseShopeeConversionReport(text, {
        userCashbackPercent: boosterSettings.userCashbackPercent,
      });

      const unmatchedOrders = report.unmatchedOrders.map((u) => ({
        orderId: u.orderId,
        subId: u.subId || "(trống)",
        productName: u.productName,
        commissionAmount: u.commissionAmount,
        orderedAt: u.orderedAt,
      }));

      if (report.totalRows === 0) {
        setCsvUploadResult({
          success: false,
          message: report.warnings[0] || "Không đọc được dòng đơn hàng nào trong file CSV.",
        });
        return;
      }

      if (report.validOrders.length === 0) {
        setCsvUploadResult({
          success: true,
          message: `Đã đọc ${report.totalRows} đơn từ file CSV nhưng chưa có đơn nào khớp Sub_ID DealHoàn (${unmatchedOrders.length} đơn chưa khớp Sub_ID).`,
          unmatchedOrders,
          failedOrders: [],
        });
        return;
      }

      const BATCH_SIZE = 25;
      const totalValid = report.validOrders.length;
      const totalBatches = Math.ceil(totalValid / BATCH_SIZE);

      let totalImported = 0;
      const allSyncedOrders: Array<Record<string, unknown>> = [];
      const allFailedOrders: Array<{
        orderId: string;
        subId: string;
        productName: string;
        commissionAmount: number;
        error: string;
      }> = [];

      const postBatchWithRetry = async (payload: Record<string, unknown>, batchIndex: number) => {
        const MAX_ATTEMPTS = 2;
        let lastErr: unknown = null;

        for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
          try {
            const res = await fetch("/api/admin/shopee/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
              body: JSON.stringify(payload),
            });

            const rawBody = await res.text();
            let data: Record<string, unknown> = {};
            try {
              data = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
            } catch {
              if (!res.ok) {
                throw new Error(`Máy chủ phản hồi lỗi HTTP ${res.status} ở lô ${batchIndex + 1}/${totalBatches}.`);
              }
              throw new Error(`Phản hồi không hợp lệ từ máy chủ ở lô ${batchIndex + 1}/${totalBatches}.`);
            }

            if (!res.ok || !data.success) {
              const serverError = typeof data.error === "string" ? data.error : `Lỗi HTTP ${res.status}`;
              // Không retry lỗi quyền/validation 4xx (trừ 408/429)
              if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
                throw new Error(serverError);
              }
              throw new Error(serverError);
            }

            return data;
          } catch (err: unknown) {
            lastErr = err;
            const isNetworkError =
              err instanceof TypeError ||
              (err instanceof Error && /failed to fetch|networkerror|load failed/i.test(err.message));
            if (isNetworkError && attempt < MAX_ATTEMPTS) {
              setCsvUploadProgress(`Kết nối chập chờn, đang thử lại lô ${batchIndex + 1}/${totalBatches}...`);
              await new Promise((r) => setTimeout(r, 800));
              continue;
            }
            if (isNetworkError) {
              const savedHint =
                totalImported > 0
                  ? ` Đã lưu thành công ${totalImported}/${totalValid} đơn trước khi mất kết nối;`
                  : "";
              throw new Error(
                `Không thể kết nối tới máy chủ khi nạp lô ${batchIndex + 1}/${totalBatches} (mất mạng, phiên server khởi động lại hoặc timeout).${savedHint} Vui lòng kiểm tra kết nối hoặc tải lại trang rồi nạp lại file (các đơn đã lưu sẽ không bị cộng trùng).`
              );
            }
            throw err;
          }
        }
        throw lastErr instanceof Error ? lastErr : new Error("Không thể nạp file CSV.");
      };

      for (let b = 0; b < totalBatches; b++) {
        const start = b * BATCH_SIZE;
        const chunk = report.validOrders.slice(start, start + BATCH_SIZE);
        const isFinalBatch = b === totalBatches - 1;
        setCsvUploadProgress(
          totalBatches > 1
            ? `Đang nạp ${Math.min(start + chunk.length, totalValid)}/${totalValid} đơn (lô ${b + 1}/${totalBatches})...`
            : `Đang nạp ${totalValid} đơn hàng...`
        );

        const compactOrders = chunk.map((o) => ({
          orderId: o.orderId,
          platform: o.platform || "Shopee",
          subId: o.subId,
          userId: o.userId || undefined,
          productName: o.productName,
          orderValue: o.orderValue,
          commissionAmount: o.commissionAmount,
          status: o.status,
          orderedAt: o.orderedAt,
          completedAt: o.completedAt,
          note: o.note,
        }));

        const data = await postBatchWithRetry(
          {
            orders: compactOrders,
            totalRows: report.totalRows,
            skipConfigUpdate: !isFinalBatch,
            ...(isFinalBatch
              ? {
                  summary: {
                    importedCount: totalImported,
                    totalRows: report.totalRows,
                    unmatchedCount: unmatchedOrders.length,
                    failedCount: allFailedOrders.length,
                  },
                }
              : {}),
          },
          b
        );

        totalImported += Number(data.importedCount || 0);
        if (Array.isArray(data.syncedOrders)) {
          allSyncedOrders.push(...(data.syncedOrders as Array<Record<string, unknown>>));
        }
        if (Array.isArray(data.failedOrders)) {
          allFailedOrders.push(
            ...(data.failedOrders as Array<{
              orderId: string;
              subId: string;
              productName: string;
              commissionAmount: number;
              error: string;
            }>)
          );
        }
      }

      const extraNotices: string[] = [];
      if (unmatchedOrders.length > 0) extraNotices.push(`${unmatchedOrders.length} đơn chưa khớp Sub_ID`);
      if (allFailedOrders.length > 0) extraNotices.push(`${allFailedOrders.length} đơn lưu lỗi`);
      const suffix = extraNotices.length > 0 ? ` (${extraNotices.join(", ")})` : "";
      const finalMsg = `Đã nạp ${totalImported}/${report.totalRows} đơn hàng từ file CSV Shopee!${suffix}`;

      setCsvUploadResult({
        success: true,
        message: finalMsg,
        unmatchedOrders,
        failedOrders: allFailedOrders,
      });
      setToastMsg("🎉 " + finalMsg);
      setTimeout(() => setToastMsg(null), 4000);

      if (allSyncedOrders.length > 0) {
        setRecentSyncedOrders((prev) => {
          const merged = new Map<string, (typeof prev)[number]>();
          for (const o of allSyncedOrders) {
            const plat = (o.platform as "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada") || "Shopee";
            const key = `${plat}:${String(o.orderId || "").trim().toUpperCase()}`;
            if (o.orderId) merged.set(key, { ...(o as (typeof prev)[number]), platform: plat });
          }
          for (const o of prev) {
            const plat = o.platform || "Shopee";
            const key = `${plat}:${String(o.orderId || "").trim().toUpperCase()}`;
            if (o.orderId && !merged.has(key)) merged.set(key, o);
          }
          return Array.from(merged.values());
        });
      }
      await Promise.allSettled([reloadUsers(), loadShopeeSyncConfig()]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Lỗi đọc file CSV";
      setCsvUploadResult({ success: false, message: msg });
    } finally {
      setIsUploadingCsv(false);
      setCsvUploadProgress(null);
      if (csvFileInputRef.current) csvFileInputRef.current.value = "";
    }
  };

  const getAdminFetchHeaders = (): Record<string, string> => {
    if (typeof window === "undefined") return {};
    const key = new URLSearchParams(window.location.search).get("key") || "";
    return key ? { "x-admin-key": key } : {};
  };

  const loadOrderAnomalyAudit = async () => {
    setIsAuditingOrders(true);
    try {
      const res = await fetch("/api/admin/orders/audit", {
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setOrderAudit({
            totalScanned: Number(data.totalScanned) || 0,
            inflatedCount: Number(data.inflatedCount) || 0,
            warningCount: Number(data.warningCount) || 0,
            totalOvercredited: Number(data.totalOvercredited) || 0,
            anomalies: Array.isArray(data.anomalies) ? data.anomalies : [],
          });
        }
      }
    } catch (err) {
      console.warn("Failed to load order anomaly audit:", err);
    } finally {
      setIsAuditingOrders(false);
    }
  };

  const handleFixInflatedOrders = async (singleItem?: { orderId: string; platform: string }) => {
    if (isFixingAnomalies) return;
    setIsFixingAnomalies(true);
    setAuditFixResult(null);
    try {
      const res = await fetch("/api/admin/orders/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify(singleItem ? { items: [singleItem] } : {}),
      });
      const data = await res.json();
      const msg = data.message || data.error || "Đã xử lý xong.";
      setAuditFixResult({ success: Boolean(res.ok && data.success), message: msg });
      setToastMsg((res.ok && data.success ? "✓ " : "⚠️ ") + msg);
      setTimeout(() => setToastMsg(null), 5000);
      await Promise.allSettled([reloadUsers(), loadShopeeSyncConfig()]);
    } catch {
      setAuditFixResult({ success: false, message: "Lỗi kết nối khi điều chỉnh đơn lệch." });
    } finally {
      setIsFixingAnomalies(false);
    }
  };

  const loadShopeeSyncConfig = async () => {
    void loadOrderAnomalyAudit();
    try {
      const res = await fetch("/api/admin/shopee/sync", {
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.config) {
          if (data.config.shopeeCookie && !shopeeCookie) {
            setShopeeCookie(data.config.shopeeCookie);
          }
          if (data.config.accesstradeToken && !accesstradeToken) {
            setAccesstradeToken(data.config.accesstradeToken);
          }
          if (data.config.shopeeAppId && !shopeeAppId) {
            setShopeeAppId(data.config.shopeeAppId);
          }
          setHasShopeeOpenApi(Boolean(data.config.hasShopeeOpenApi));
          setAutoSyncEnabled(data.config.autoSyncEnabled ?? true);
          setLastSyncAt(data.config.lastSyncAt || null);
          setLastSyncResult(data.config.lastSyncResult || null);
        }
        if (Array.isArray(data.recentOrders)) {
          setRecentSyncedOrders(
            data.recentOrders.map((o: any) => ({
              orderId: o.order_id || o.orderId,
              platform: (o.platform || "Shopee") as "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada",
              subId: o.sub_id || o.subId,
              userId: o.user_id || o.userId,
              productName: o.product_name || o.productName,
              orderValue: o.order_value || o.orderValue,
              commissionAmount: o.commission_amount || o.commissionAmount,
              cashbackAmount: o.cashback_amount || o.cashbackAmount,
              status: o.status,
              orderedAt: o.ordered_at || o.created_at,
              confirmedAt: o.confirmed_at || o.confirmedAt || undefined,
              completedAt: o.completed_at || o.completedAt || undefined,
              note: o.note || undefined,
            }))
          );
        }
      }
    } catch (err) {
      console.warn("Failed to load shopee sync config:", err);
    }
  };

  const handleToggleAutoSync = async (enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    try {
      const res = await fetch("/api/admin/shopee/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({ autoSyncEnabled: enabled }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setToastMsg("✓ " + data.message);
        setTimeout(() => setToastMsg(null), 3000);
      }
    } catch {
      console.warn("Failed to toggle auto sync");
    }
  };

  const handleSyncShopee = async (silent = false) => {
    if (!shopeeCookie.trim()) {
      if (!silent) alert("Vui lòng dán chuỗi Cookie Shopee Affiliate để hệ thống tự động đồng bộ.");
      return;
    }

    if (!silent) setIsSyncingShopee(true);
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem("dealhoan_shopee_cookie", shopeeCookie.trim());
      }
      const res = await fetch("/api/admin/shopee/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({ cookie: shopeeCookie.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setShopeeSyncResult({
          success: true,
          message: data.message,
          details: data.summary,
        });
        setLastSyncAt(new Date().toISOString());
        setLastSyncResult(data.message);
        if (Array.isArray(data.syncedOrders) && data.syncedOrders.length > 0) {
          setRecentSyncedOrders(data.syncedOrders);
        }
        if (!silent) {
          setToastMsg("🎉 " + data.message);
          setTimeout(() => setToastMsg(null), 4000);
        }
        await reloadUsers();
      } else {
        setShopeeSyncResult({
          success: false,
          message: data.message || data.error || "Không thể đồng bộ tự động từ Shopee. Vui lòng thử nạp bằng File CSV (Cách 2).",
        });
        setLastSyncResult("Lỗi: " + (data.message || data.error || "Không thể đồng bộ"));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Lỗi kết nối";
      setShopeeSyncResult({ success: false, message: msg });
    } finally {
      if (!silent) setIsSyncingShopee(false);
    }
  };

  const handleSaveAccesstradeToken = async () => {
    try {
      setIsSavingAtToken(true);
      setAtTokenResult(null);
      const res = await fetch("/api/admin/shopee/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({ accesstradeToken: accesstradeToken.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAtTokenResult({ success: true, message: data.message || "Đã lưu token thành công!" });
        setToastMsg("✅ Đã lưu mã AccessTrade Token cho TikTok Shop");
        setTimeout(() => setToastMsg(null), 3000);
      } else {
        setAtTokenResult({ success: false, message: data.error || "Không thể lưu token" });
      }
    } catch {
      setAtTokenResult({ success: false, message: "Lỗi kết nối máy chủ" });
    } finally {
      setIsSavingAtToken(false);
    }
  };

  const handleSaveShopeeOpenApi = async () => {
    if (!shopeeAppId.trim()) {
      setOpenApiResult({ success: false, message: "Vui lòng nhập Shopee App ID" });
      return;
    }
    setIsSavingOpenApi(true);
    setOpenApiResult(null);
    try {
      const res = await fetch("/api/admin/shopee/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({
          shopeeAppId: shopeeAppId.trim(),
          shopeeSecret: shopeeSecret.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setHasShopeeOpenApi(true);
        setOpenApiResult({
          success: true,
          message: data.message || "🎉 Đã kết nối Shopee Open API thành công! Hệ thống sẽ tự động quét và đưa sản phẩm Hoa hồng Xtra lên Deal chớp nhoáng.",
        });
        setToastMsg("✅ Đã lưu cấu hình Shopee Open API!");
        setTimeout(() => setToastMsg(null), 3000);
      } else {
        setOpenApiResult({ success: false, message: data.error || "Không thể lưu thông tin Open API" });
      }
    } catch {
      setOpenApiResult({ success: false, message: "Lỗi kết nối máy chủ" });
    } finally {
      setIsSavingOpenApi(false);
    }
  };

  const loadCuratedXtraDeals = async () => {
    try {
      const res = await fetch("/api/admin/deals/curate", {
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.deals)) {
          setCuratedXtraList(data.deals);
        }
      }
    } catch {}
  };

  const handleImportXtraDeals = async () => {
    if (!xtraUrls.trim()) {
      setXtraImportResult({ success: false, message: "Vui lòng dán ít nhất 1 link Shopee" });
      return;
    }
    setIsImportingXtra(true);
    setXtraImportResult(null);
    try {
      const res = await fetch("/api/admin/deals/curate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({
          urls: xtraUrls.trim(),
          commissionPercent: Number(xtraCommission) || 70,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setXtraImportResult({ success: true, message: data.message });
        setXtraUrls("");
        if (Array.isArray(data.deals)) {
          setCuratedXtraList(data.deals);
        }
        setToastMsg("✅ Đã nạp sản phẩm Hoa hồng Xtra vào Deal chớp nhoáng!");
        setTimeout(() => setToastMsg(null), 3000);
      } else {
        setXtraImportResult({ success: false, message: data.error || "Lỗi khi nhập deal" });
      }
    } catch {
      setXtraImportResult({ success: false, message: "Lỗi kết nối máy chủ" });
    } finally {
      setIsImportingXtra(false);
    }
  };

  const handleDeleteXtraDeal = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/deals/curate?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (id === "all") {
          setCuratedXtraList([]);
        } else if (Array.isArray(data.deals)) {
          setCuratedXtraList(data.deals);
        } else {
          setCuratedXtraList((prev) => prev.filter((d) => d.id !== id));
        }
        setToastMsg("🗑️ Đã xóa deal Hoa hồng Xtra");
        setTimeout(() => setToastMsg(null), 2500);
      }
    } catch {}
  };

  // Tự động chạy ngầm định kỳ 15 phút mà không cần ai bấm nút
  useEffect(() => {
    loadShopeeSyncConfig();
    loadCuratedXtraDeals();
    const interval = setInterval(() => {
      if (autoSyncEnabled && shopeeCookie) {
        handleSyncShopee(true);
      }
    }, 15 * 60 * 1000);
    return () => clearInterval(interval);
  }, [autoSyncEnabled, shopeeCookie]);

  // Tải cấu hình tỷ lệ hoàn tiền & chương trình giới thiệu
  const loadBoosterSettings = async () => {
    setSettingsLoading(true);
    try {
      const res = await fetch("/api/admin/settings", {
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.settings) {
          setBoosterSettings(data.settings);
        }
        if (data.referralSettings) {
          setReferralSettings(data.referralSettings);
        }
        if (data.siteTheme) {
          setSiteTheme(data.siteTheme);
        }
      }
    } catch (err) {
      console.warn("Failed to load booster settings:", err);
    } finally {
      setSettingsLoading(false);
    }
  };

  const handleSelectSiteTheme = async (nextTheme: SiteThemeId) => {
    setSavingTheme(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({ siteTheme: nextTheme }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.siteTheme) {
          setSiteTheme(data.siteTheme);
        } else {
          setSiteTheme((prev) => ({ ...prev, activeTheme: nextTheme, updatedAt: new Date().toISOString() }));
        }
        try {
          window.dispatchEvent(
            new CustomEvent("dealhoan:theme-updated", {
              detail: {
                activeTheme: nextTheme,
                music: data.siteTheme?.music ?? siteTheme.music,
              },
            })
          );
        } catch {}
        setToastMsg(
          nextTheme === "christmas"
            ? "🎄 Đã bật giao diện Giáng Sinh cho toàn bộ màn hình người dùng!"
            : "✓ Đã chuyển về giao diện Mặc định DealHoàn!"
        );
        setTimeout(() => setToastMsg(null), 3500);
      } else {
        setToastMsg("⚠️ " + (data.error || "Không thể đổi giao diện."));
        setTimeout(() => setToastMsg(null), 3500);
      }
    } catch {
      setToastMsg("⚠️ Lỗi kết nối khi đổi giao diện.");
      setTimeout(() => setToastMsg(null), 3500);
    } finally {
      setSavingTheme(false);
    }
  };

  const handleSaveSiteMusic = async (nextMusic: SiteMusicSettings) => {
    setSavingMusic(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({ siteMusic: nextMusic }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.siteTheme) {
          setSiteTheme(data.siteTheme);
        } else {
          setSiteTheme((prev) => ({
            ...prev,
            music: nextMusic,
            updatedAt: new Date().toISOString(),
          }));
        }
        try {
          window.dispatchEvent(
            new CustomEvent("dealhoan:theme-updated", {
              detail: {
                activeTheme: data.siteTheme?.activeTheme ?? siteTheme.activeTheme,
                music: data.siteTheme?.music ?? nextMusic,
              },
            })
          );
        } catch {}
        const activeCount = nextMusic.tracks.filter((t) => t.enabled).length;
        setToastMsg(
          nextMusic.enabled
            ? `🎵 Đã lưu cài đặt nhạc nền (${activeCount} bài đang bật, chế độ ${
                nextMusic.playMode === "sequential" ? "theo thứ tự" : "ngẫu nhiên"
              })!`
            : "✓ Đã tắt nhạc nền trên trang người dùng!"
        );
        setTimeout(() => setToastMsg(null), 3500);
      } else {
        setToastMsg("⚠️ " + (data.error || "Không thể lưu cài đặt nhạc nền."));
        setTimeout(() => setToastMsg(null), 3500);
      }
    } catch {
      setToastMsg("⚠️ Lỗi kết nối khi lưu cài đặt nhạc nền.");
      setTimeout(() => setToastMsg(null), 3500);
    } finally {
      setSavingMusic(false);
    }
  };

  // Lưu cấu hình tỷ lệ hoàn tiền & chương trình giới thiệu
  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({
          ...boosterSettings,
          referralSettings,
          siteTheme: siteTheme.activeTheme,
          siteMusic: siteTheme.music,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (data.settings) setBoosterSettings(data.settings);
        if (data.referralSettings) setReferralSettings(data.referralSettings);
        if (data.siteTheme) {
          setSiteTheme(data.siteTheme);
          try {
            window.dispatchEvent(
              new CustomEvent("dealhoan:theme-updated", {
                detail: {
                  activeTheme: data.siteTheme.activeTheme,
                  music: data.siteTheme.music,
                },
              })
            );
          } catch {}
        }
        setToastMsg("✓ Đã lưu cấu hình hệ thống, nhạc nền & giới thiệu thành công!");
        setTimeout(() => setToastMsg(null), 3500);
      } else {
        setToastMsg("⚠️ " + (data.error || "Không thể lưu cấu hình."));
        setTimeout(() => setToastMsg(null), 3500);
      }
    } catch {
      setToastMsg("⚠️ Lỗi kết nối khi lưu cấu hình.");
      setTimeout(() => setToastMsg(null), 3500);
    } finally {
      setSavingSettings(false);
    }
  };

  const reloadUsers = async () => {
    try {
      const res = await fetch("/api/admin/users", {
        headers: getAdminFetchHeaders(),
      });
      if (res.status === 403) {
        console.warn("Reload users: 403 Forbidden. Retaining current data.");
        return;
      }
      const data = await res.json();
      if (res.ok && data.users) {
        const merged = applyLocalBalanceOverrides(data.users);
        setUsers(merged);
        if (data.stats) setStats(data.stats);
        if (typeof data.isRealData === "boolean") {
          setIsRealData(data.isRealData);
        }
      }
    } catch (err) {
      console.warn("Reload users error:", err);
    }
    loadAllWithdrawals();
  };

  // Tải danh sách tất cả yêu cầu rút tiền từ CSDL
  const loadAllWithdrawals = async () => {
    setLoadingAllWithdrawals(true);
    try {
      const res = await fetch("/api/admin/withdrawals", {
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.withdrawals)) {
          // Lọc triệt để các lệnh rút test của Huy Quang Vũ (100k)
          const validWithdrawals = data.withdrawals.filter((w: any) => !isHqvTestWithdrawal(w));
          setAllWithdrawals(validWithdrawals);
        }
      }
    } catch (err) {
      console.warn("Failed to load all withdrawals:", err);
    } finally {
      setLoadingAllWithdrawals(false);
    }
  };

  // Xóa trực tiếp một lệnh rút tiền (tiện lợi cho việc dọn dẹp lệnh test)
  const handleDeleteWithdrawalDirect = async (item: AdminWithdrawalRecord) => {
    if (
      !confirm(
        `Bạn có chắc chắn muốn xóa lệnh rút ${formatVnd(item.amount)} của ${item.userName}?\nThao tác này sẽ loại bỏ lệnh rút khỏi danh sách và số liệu chi trả.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/withdrawals?id=${item.id}`, {
        method: "DELETE",
        headers: getAdminFetchHeaders(),
      });
      if (res.ok) {
        setAllWithdrawals((prev) => prev.filter((w) => w.id !== item.id));
        setToastMsg("✓ Đã xóa lệnh rút tiền thành công.");
        setTimeout(() => setToastMsg(null), 3000);
      } else {
        const data = await res.json();
        alert(data.error || "Không thể xóa lệnh rút tiền.");
      }
    } catch (err) {
      console.warn("Delete withdrawal error:", err);
      alert("Đã xảy ra lỗi khi xóa lệnh rút.");
    }
  };

  // Duyệt hoặc từ chối trực tiếp yêu cầu rút tiền
  const handleApproveWithdrawalDirect = async (
    item: AdminWithdrawalRecord,
    action: "completed" | "rejected"
  ) => {
    let note = "";
    if (action === "rejected") {
      const reason = prompt(
        `Nhập lý do từ chối lệnh rút ${formatVnd(item.amount)} của ${item.userName}:`,
        "Thông tin tài khoản ngân hàng chưa chính xác"
      );
      if (!reason) return;
      note = reason;
    }

    setApprovingWithdrawalId(item.id);
    try {
      const res = await fetch("/api/admin/withdrawals", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAdminFetchHeaders(),
        },
        body: JSON.stringify({
          withdrawalId: item.id,
          status: action,
          note,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setToastMsg(
          action === "completed"
            ? `✅ Đã duyệt chuyển ${formatVnd(item.amount)} cho ${item.bankAccountName || item.userName}!`
            : `❌ Đã từ chối lệnh rút và hoàn trả ${formatVnd(item.amount)} về ví người dùng!`
        );
        setTimeout(() => setToastMsg(null), 3500);
        setAllWithdrawals((prev) =>
          prev.map((w) => (w.id === item.id ? { ...w, status: action, note } : w))
        );
        reloadUsers();
      } else {
        setToastMsg("⚠️ " + (data.error || "Không thể cập nhật trạng thái lệnh rút"));
        setTimeout(() => setToastMsg(null), 3500);
      }
    } catch {
      setToastMsg("⚠️ Lỗi kết nối khi cập nhật lệnh rút");
      setTimeout(() => setToastMsg(null), 3500);
    } finally {
      setApprovingWithdrawalId(null);
    }
  };

  // Sao chép nhanh số tài khoản ngân hàng để dán vào App ngân hàng
  const handleCopySTK = (stk: string, bank: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(stk);
      setCopiedSTK(stk);
      setToastMsg(`📋 Đã sao chép STK: ${stk} (${bank})`);
      setTimeout(() => {
        setCopiedSTK(null);
        setToastMsg(null);
      }, 2500);
    }
  };

  // Xuất file CSV danh sách lệnh rút tiền
  const exportWithdrawalsToCsv = () => {
    if (filteredWithdrawals.length === 0) {
      setToastMsg("⚠️ Không có dữ liệu để xuất file");
      setTimeout(() => setToastMsg(null), 2500);
      return;
    }

    const headers = [
      "Mã Lệnh",
      "Họ Tên",
      "Email",
      "Mã Ref",
      "Số Tiền (VNĐ)",
      "Ngân Hàng",
      "Số Tài Khoản",
      "Chủ Tài Khoản",
      "Trạng Thái",
      "Ghi Chú",
      "Ngày Tạo",
    ];

    const rows = filteredWithdrawals.map((w) => [
      w.id,
      `"${w.userName.replace(/"/g, '""')}"`,
      w.userEmail,
      w.userRefCode,
      w.amount,
      `"${w.bankName.replace(/"/g, '""')}"`,
      `'${w.bankAccountNo}`,
      `"${w.bankAccountName.replace(/"/g, '""')}"`,
      w.status === "completed" ? "Đã chuyển" : w.status === "pending" ? "Chờ duyệt" : "Bị từ chối",
      `"${(w.note || "").replace(/"/g, '""')}"`,
      w.createdAt,
    ]);

    const csvContent =
      "\uFEFF" +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `DealHoan_LenhRutTien_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setToastMsg("📥 Đã xuất file CSV lệnh rút tiền thành công!");
    setTimeout(() => setToastMsg(null), 2500);
  };

  // Tự động tải dữ liệu thực tế mới nhất từ CSDL khi trang mount
  useEffect(() => {
    let isMounted = true;

    // Lưu secret key vào cookie nếu được truyền qua URL query (?key=...)
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const key = urlParams.get("key");
      if (key) {
        document.cookie = `dealhoan_admin_key=${encodeURIComponent(key)}; path=/; max-age=2592000; SameSite=Lax`;
      }
    }

    async function syncRealData() {
      try {
        const res = await fetch("/api/admin/users", {
          headers: getAdminFetchHeaders(),
        });
        if (res.status === 403) {
          console.warn("API /api/admin/users returned 403. Keeping existing state without reload.");
          return;
        }
        const data = await res.json();
        if (isMounted && res.ok && data.users) {
          const merged = applyLocalBalanceOverrides(data.users);
          setUsers(merged);
          if (data.stats) setStats(data.stats);
          if (typeof data.isRealData === "boolean") {
            setIsRealData(data.isRealData);
          }
        }
      } catch (err) {
        console.warn("Auto-sync real users error:", err);
      }
    }
    syncRealData();
    loadBoosterSettings();
    loadAllWithdrawals();
    return () => {
      isMounted = false;
    };
  }, []);

  // Tính toán số liệu thống kê rút tiền
  const pendingWithdrawals = allWithdrawals.filter((w) => w.status === "pending");
  const completedWithdrawals = allWithdrawals.filter((w) => w.status === "completed");
  const rejectedWithdrawals = allWithdrawals.filter((w) => w.status === "rejected");
  const pendingWithdrawalsCount = pendingWithdrawals.length;
  const pendingWithdrawalsSum = pendingWithdrawals.reduce((sum, w) => sum + (w.amount || 0), 0);
  const completedWithdrawalsSum = completedWithdrawals.reduce((sum, w) => sum + (w.amount || 0), 0);
  const totalWithdrawalsSum = allWithdrawals.reduce((sum, w) => sum + (w.amount || 0), 0);

  const [withdrawalSort, setWithdrawalSort] = useState<"created_desc" | "amount_desc" | "amount_asc" | "created_asc">("created_desc");
  const [withdrawalPage, setWithdrawalPage] = useState(1);
  const [withdrawalPageSize, setWithdrawalPageSize] = useState(10);

  const filteredWithdrawals = useMemo(() => {
    return allWithdrawals.filter((w) => {
      if (withdrawalFilter !== "all" && w.status !== withdrawalFilter) {
        return false;
      }
      if (withdrawalSearch.trim()) {
        const q = withdrawalSearch.trim().toLowerCase();
        const matchEmail = (w.userEmail || "").toLowerCase().includes(q);
        const matchName = (w.userName || "").toLowerCase().includes(q);
        const matchBank = (w.bankName || "").toLowerCase().includes(q);
        const matchSTK = (w.bankAccountNo || "").toLowerCase().includes(q);
        const matchAccName = (w.bankAccountName || "").toLowerCase().includes(q);
        const matchRef = (w.userRefCode || "").toLowerCase().includes(q);
        const matchId = (w.id || "").toLowerCase().includes(q);
        return matchEmail || matchName || matchBank || matchSTK || matchAccName || matchRef || matchId;
      }
      return true;
    }).sort((a, b) => {
      if (withdrawalSort === "created_asc") return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (withdrawalSort === "amount_desc") return (b.amount || 0) - (a.amount || 0);
      if (withdrawalSort === "amount_asc") return (a.amount || 0) - (b.amount || 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [allWithdrawals, withdrawalFilter, withdrawalSearch, withdrawalSort]);

  const totalWithdrawalPages = Math.max(1, Math.ceil(filteredWithdrawals.length / withdrawalPageSize));
  const safeWithdrawalPage = Math.min(Math.max(1, withdrawalPage), totalWithdrawalPages);
  const paginatedWithdrawals = filteredWithdrawals.slice(
    (safeWithdrawalPage - 1) * withdrawalPageSize,
    safeWithdrawalPage * withdrawalPageSize
  );

  // Bộ lọc
  const [searchQuery, setSearchQuery] = useState("");
  const [bankFilter, setBankFilter] = useState<"all" | "linked" | "unlinked">("all");
  const [balanceFilter, setBalanceFilter] = useState<"all" | "positive" | "zero" | "pending">("all");
  const [sortBy, setSortBy] = useState<
    | "smart_desc"
    | "created_desc"
    | "balance_desc"
    | "balance_asc"
    | "withdrawn_desc"
    | "name_asc"
  >("smart_desc");

  // Phân trang
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Tự động trở về trang 1 khi thay đổi điều kiện lọc, tìm kiếm hoặc sắp xếp
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, bankFilter, balanceFilter, sortBy]);

  // Modal Chi tiết User
  const [selectedUser, setSelectedUser] = useState<AdminUserItem | null>(null);
  const [userWithdrawals, setUserWithdrawals] = useState<Array<{
    id: string;
    amount: number;
    bank_name: string;
    bank_account_no: string;
    bank_account_name: string;
    status: "pending" | "completed" | "rejected";
    note?: string | null;
    created_at: string;
  }>>([]);
  const [loadingWithdrawals, setLoadingWithdrawals] = useState(false);

  // Danh sách đơn hoàn tiền của user trong Modal
  const [userOrders, setUserOrders] = useState<Array<{
    id: string;
    order_id: string;
    platform: string;
    product_name?: string | null;
    order_value?: number;
    cashback_amount: number;
    status: "pending" | "completed" | "rejected";
    note?: string | null;
    created_at: string;
    ordered_at?: string;
  }>>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  // Lọc sạch các đơn demo/test giả lập trong modal chi tiết thành viên
  const filteredUserOrders = useMemo(() => {
    return userOrders.filter((ord) => !isSyntheticTestOrder(ord));
  }, [userOrders]);

  // Modal điều chỉnh số dư
  const [adjustBalanceMode, setAdjustBalanceMode] = useState(false);
  const [newBalance, setNewBalance] = useState<number>(0);
  const [newPending, setNewPending] = useState<number>(0);
  const [newLocked, setNewLocked] = useState<number>(0);
  const [adjustNote, setAdjustNote] = useState("");
  const [isUpdatingUser, setIsUpdatingUser] = useState(false);
  const [showOrdersDropdown, setShowOrdersDropdown] = useState(false);
  const [modalOrderFilter, setModalOrderFilter] = useState<"all" | "pending" | "completed" | "rejected">("all");
  const [showWithdrawalsDropdown, setShowWithdrawalsDropdown] = useState(false);

  // Copied state indicator
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const refreshData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users");
      const data = await res.json();
      if (res.ok && data.users) {
        const merged = applyLocalBalanceOverrides(data.users);
        setUsers(merged);
        if (data.stats) setStats(data.stats);
        if (typeof data.isRealData === "boolean") {
          setIsRealData(data.isRealData);
        }
        showToast(
          data.isRealData
            ? `✓ Đã tải CSDL (${data.users.length} user)`
            : "✓ Đã làm mới dữ liệu"
        );
      } else {
        showToast("⚠️ " + (data.error || "Không thể tải dữ liệu"));
      }
    } catch {
      showToast("⚠️ Lỗi kết nối máy chủ");
    } finally {
      setLoading(false);
    }
  };

  // Sao chép nhanh số tài khoản ngân hàng
  const copyToClipboard = (text: string, label: string, idForAnim?: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    if (idForAnim) {
      setCopiedId(idForAnim);
      setTimeout(() => setCopiedId((curr) => (curr === idForAnim ? null : curr)), 1800);
    }
    showToast(`✓ Đã sao chép ${label}`);
  };

  // Mở modal xem chi tiết người dùng
  const openUserDetail = async (user: AdminUserItem) => {
    setSelectedUser(user);
    setNewBalance(user.balance);
    setNewPending(user.pendingBalance);
    setNewLocked(user.lockedBalance ?? 0);
    setAdjustNote("");
    setAdjustBalanceMode(false);
    setShowOrdersDropdown(false);
    setModalOrderFilter("all");
    setShowWithdrawalsDropdown(false);
    setLoadingWithdrawals(true);
    setLoadingOrders(true);

    try {
      const res = await fetch(`/api/admin/users/${user.id}/withdrawals`, {
        headers: getAdminFetchHeaders(),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.withdrawals)) {
        setUserWithdrawals(data.withdrawals);
      } else {
        setUserWithdrawals([]);
      }
    } catch {
      setUserWithdrawals([]);
    } finally {
      setLoadingWithdrawals(false);
    }

    try {
      const oRes = await fetch(`/api/admin/orders?userId=${user.id}`, {
        headers: getAdminFetchHeaders(),
      });
      const oData = await oRes.json();
      if (oRes.ok && Array.isArray(oData.orders)) {
        setUserOrders(oData.orders);
      } else {
        setUserOrders([]);
      }
    } catch {
      setUserOrders([]);
    } finally {
      setLoadingOrders(false);
    }
  };

  // Cập nhật số dư người dùng
  const handleSaveBalance = async () => {
    if (!selectedUser) return;
    setIsUpdatingUser(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({
          userId: selectedUser.id,
          balance: Number(newBalance),
          pendingBalance: Number(newPending),
          lockedBalance: Number(newLocked),
          note: adjustNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        const finalBalance =
          typeof data.wallet?.balance === "number" ? Number(data.wallet.balance) : Number(newBalance);
        const finalPending =
          typeof data.wallet?.pending_balance === "number"
            ? Number(data.wallet.pending_balance)
            : Number(newPending);
        const finalLocked =
          typeof data.wallet?.locked_balance === "number"
            ? Number(data.wallet.locked_balance)
            : Number(newLocked);

        // Lưu override vào localStorage để chống việc tải lại trang bị reset
        try {
          const raw = localStorage.getItem("dealhoan_admin_balance_overrides");
          const map = raw ? JSON.parse(raw) : {};
          map[selectedUser.id] = {
            balance: finalBalance,
            pendingBalance: finalPending,
            updatedAt: Date.now(),
          };
          localStorage.setItem("dealhoan_admin_balance_overrides", JSON.stringify(map));
        } catch {}

        showToast("✅ Đã cập nhật số dư & ghi Sổ cái");
        setUsers((prev) =>
          prev.map((u) =>
            u.id === selectedUser.id
              ? {
                  ...u,
                  balance: finalBalance,
                  pendingBalance: finalPending,
                  lockedBalance: finalLocked,
                  totalEarned: finalBalance + u.totalWithdrawn,
                }
              : u
          )
        );
        setSelectedUser((prev) =>
          prev
            ? {
                ...prev,
                balance: finalBalance,
                pendingBalance: finalPending,
                lockedBalance: finalLocked,
                totalEarned: finalBalance + prev.totalWithdrawn,
              }
            : null
        );
        setNewBalance(finalBalance);
        setNewPending(finalPending);
        setNewLocked(finalLocked);
        setAdjustNote("");
        setAdjustBalanceMode(false);
        void reloadUsers();
      } else {
        showToast("⚠️ " + (data.error || "Không thể cập nhật"));
      }
    } catch {
      showToast("⚠️ Lỗi kết nối khi cập nhật");
    } finally {
      setIsUpdatingUser(false);
    }
  };

  // Duyệt hoặc từ chối lệnh rút tiền
  const handleUpdateWithdrawalStatus = async (
    withdrawalId: string,
    newStatus: "completed" | "rejected"
  ) => {
    if (!selectedUser) return;
    const promptNote =
      newStatus === "completed"
        ? ""
        : prompt("Nhập lý do từ chối lệnh rút tiền:") || "Sai thông tin tài khoản ngân hàng";

    try {
      const res = await fetch(`/api/admin/users/${selectedUser.id}/withdrawals`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
        body: JSON.stringify({
          withdrawalId,
          status: newStatus,
          note: promptNote,
        }),
      });
      if (res.ok) {
        showToast(
          newStatus === "completed"
            ? "✅ Đã duyệt chuyển tiền"
            : "❌ Đã từ chối lệnh rút và hoàn trả tiền vào ví"
        );
        setUserWithdrawals((prev) =>
          prev.map((w) =>
            w.id === withdrawalId ? { ...w, status: newStatus, note: promptNote } : w
          )
        );
        refreshData();
        loadAllWithdrawals();
      }
    } catch {
      showToast("⚠️ Lỗi cập nhật lệnh rút");
    }
  };

  // Hàm dùng chung gọi PATCH /api/admin/orders cho 1 đơn hoặc hàng loạt (hỗ trợ đa sàn)
  const patchOrderStatuses = async (params: {
    orderIds: string[];
    platform: string;
    items?: Array<{ orderId: string; platform: string }>;
    status: "pending" | "completed" | "rejected";
    note: string;
    successMessage: string;
  }) => {
    const cleanIds = Array.from(new Set(params.orderIds.map((id) => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) return;

    const res = await fetch("/api/admin/orders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...getAdminFetchHeaders() },
      body: JSON.stringify({
        orderIds: cleanIds,
        platform: params.platform,
        ...(params.items && params.items.length > 0 ? { items: params.items } : {}),
        status: params.status,
        note: params.note,
      }),
    });
    const data = await res.json();
    if (res.ok && data.success) {
      const updatedMap = new Map<string, { status: string; note?: string }>();
      for (const u of data.orders || (data.order ? [data.order] : [])) {
        updatedMap.set(String(u.order_id || "").trim().toUpperCase(), {
          status: u.status,
          note: u.note,
        });
      }

      setUserOrders((prev) =>
        prev.map((o) => {
          const hit = updatedMap.get(String(o.order_id || "").trim().toUpperCase());
          return hit ? { ...o, status: params.status, note: hit.note ?? params.note } : o;
        })
      );
      setRecentSyncedOrders((prev) =>
        prev.map((o) => {
          const hit = updatedMap.get(String(o.orderId || "").trim().toUpperCase());
          return hit ? { ...o, status: params.status, note: hit.note ?? params.note } : o;
        })
      );
      setSelectedOrderIds((prev) =>
        prev.filter((id) => !updatedMap.has(String(id).trim().toUpperCase()))
      );
      showToast(params.successMessage);
      await Promise.all([reloadUsers(), loadShopeeSyncConfig()]);
    } else {
      showToast("⚠️ " + (data.error || "Không thể cập nhật đơn"));
    }
  };

  // Cập nhật trạng thái từng đơn hàng (Duyệt, Về Chờ duyệt hoặc Hủy)
  const handleUpdateOrderStatus = async (
    orderId: string,
    platform: string,
    newStatus: "pending" | "completed" | "rejected"
  ) => {
    setUpdatingOrderId(orderId);
    try {
      const note =
        newStatus === "completed"
          ? `Admin duyệt giải ngân ${platform}`
          : newStatus === "pending"
          ? "Admin chuyển về Chờ duyệt"
          : "Admin từ chối đơn hàng";
      const successMessage =
        newStatus === "completed"
          ? `✅ Đã duyệt khả dụng đơn ${orderId}!`
          : newStatus === "pending"
          ? `⏱️ Đã chuyển đơn ${orderId} về Chờ duyệt!`
          : `❌ Đã từ chối đơn ${orderId}!`;
      await patchOrderStatuses({ orderIds: [orderId], platform, status: newStatus, note, successMessage });
    } catch {
      showToast("⚠️ Lỗi kết nối khi cập nhật đơn");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  // Duyệt hàng loạt các đơn đã đối soát (đa sàn) -> cộng tiền khả dụng cho user
  const handleBatchSettleOrders = async () => {
    const targetItems = payoutReconciliation.orders
      .filter((o) => Boolean(o.orderId))
      .map((o) => ({ orderId: o.orderId, platform: o.platform || "Shopee" }));
    if (targetItems.length === 0) return;

    setIsSettlingOrders(true);
    try {
      await patchOrderStatuses({
        orderIds: targetItems.map((i) => i.orderId),
        items: targetItems,
        platform: "all",
        status: "completed",
        note: "Admin duyệt giải ngân",
        successMessage: `✅ Đã duyệt khả dụng ${targetItems.length} đơn (+${formatVnd(payoutReconciliation.totalUserCashback)})!`,
      });
    } catch {
      showToast("⚠️ Lỗi kết nối khi duyệt giải ngân hàng loạt");
    } finally {
      setIsSettlingOrders(false);
    }
  };

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  // Xuất file CSV danh sách người dùng & ngân hàng
  const exportToCsv = () => {
    if (filteredUsers.length === 0) {
      return showToast("⚠️ Không có dữ liệu để xuất file");
    }

    const headers = [
      "ID",
      "Mã Ref",
      "Họ Tên",
      "Email",
      "Vai Trò",
      "Ngày Tham Gia",
      "Số Dư Khả Dụng (VNĐ)",
      "Chờ Hoàn (VNĐ)",
      "Đang Khóa (VNĐ)",
      "Tổng Đã Rút (VNĐ)",
      "Tên Ngân Hàng",
      "Số Tài Khoản",
      "Tên Chủ Tài Khoản",
      "Trạng Thái Ngân Hàng",
    ];

    const rows = filteredUsers.map((u) => [
      escapeCsvCell(u.id),
      escapeCsvCell(u.refCode),
      escapeCsvCell(u.fullName),
      escapeCsvCell(u.email),
      escapeCsvCell(u.role),
      escapeCsvCell(formatDateShort(u.createdAt)),
      escapeCsvCell(u.balance),
      escapeCsvCell(u.pendingBalance),
      escapeCsvCell(u.lockedBalance ?? 0),
      escapeCsvCell(u.totalWithdrawn),
      escapeCsvCell(u.bankName || ""),
      escapeCsvCell(u.bankAccountNo ? `'${u.bankAccountNo}` : ""),
      escapeCsvCell(u.bankAccountName || ""),
      escapeCsvCell(u.isBankConfigured ? "Đã liên kết" : "Chưa liên kết"),
    ]);

    const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `DealHoan_DanhSachUser_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    showToast(`📥 Đã xuất CSV (${filteredUsers.length} user)`);
  };

  // Lọc và sắp xếp phía Client
  let filtered = users;

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    filtered = filtered.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.refCode.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        u.bankName.toLowerCase().includes(q) ||
        u.bankAccountNo.toLowerCase().includes(q) ||
        u.bankAccountName.toLowerCase().includes(q)
    );
  }

  if (bankFilter === "linked") {
    filtered = filtered.filter((u) => u.isBankConfigured);
  } else if (bankFilter === "unlinked") {
    filtered = filtered.filter((u) => !u.isBankConfigured);
  }

  if (balanceFilter === "positive") {
    filtered = filtered.filter((u) => u.balance > 0);
  } else if (balanceFilter === "zero") {
    filtered = filtered.filter((u) => u.balance === 0);
  } else if (balanceFilter === "pending") {
    filtered = filtered.filter((u) => u.pendingBalance > 0);
  }

  const filteredUsers = [...filtered].sort((a, b) => {
    if (sortBy === "smart_desc" || !sortBy) {
      const aTotal = (a.balance || 0) + (a.pendingBalance || 0);
      const bTotal = (b.balance || 0) + (b.pendingBalance || 0);
      if (bTotal !== aTotal) return bTotal - aTotal;
      if (b.balance !== a.balance) return b.balance - a.balance;
      if (b.pendingBalance !== a.pendingBalance) return b.pendingBalance - a.pendingBalance;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sortBy === "balance_desc") {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sortBy === "balance_asc") {
      if (a.balance !== b.balance) return a.balance - b.balance;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    if (sortBy === "created_desc") {
      const timeDiff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (timeDiff !== 0) return timeDiff;
      return b.balance - a.balance;
    }
    if (sortBy === "withdrawn_desc") {
      if (b.totalWithdrawn !== a.totalWithdrawn) return b.totalWithdrawn - a.totalWithdrawn;
      return b.balance - a.balance;
    }
    if (sortBy === "name_asc") {
      return a.fullName.localeCompare(b.fullName, "vi");
    }
    return 0;
  });

  // Tính toán dữ liệu phân trang
  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, filteredUsers.length);
  const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    if (typeof window !== "undefined") {
      const tableEl = document.querySelector(".admin-table-container");
      if (tableEl) {
        const rect = tableEl.getBoundingClientRect();
        if (rect.top < 0) {
          tableEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    }
  };

  const initials = (name: string) => {
    const parts = (name || "").trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return (name || "U").slice(0, 2).toUpperCase();
  };

  return (
    <div className={`admin-page-container ${design.root} ${design.users}`}>
      {/* Toast Notification */}
      {toastMsg && <div className="admin-toast">{toastMsg}</div>}

      <header className="admin-header">
        <div className="admin-header-inner">
          <Link href="/" className={design.brand}><span>DealHoàn</span><span className={design.adminLabel}>Quản trị</span></Link>
          <Link href="/" className="admin-back-btn"><ArrowLeft size={18} /> Về trang chủ</Link>
        </div>
      </header>

      {/* Navigation Tabs Bar */}
      <div className="admin-nav-tabs-bar">
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "users" ? "active" : ""}`}
          onClick={() => setActiveTab("users")}
        >
          <Users size={17} weight={activeTab === "users" ? "bold" : "regular"} />
          <span>Người dùng</span>
        </button>
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "withdrawals" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("withdrawals");
            loadAllWithdrawals();
          }}
        >
          <HandCoins size={17} weight={activeTab === "withdrawals" ? "bold" : "regular"} />
          <span>Duyệt rút tiền</span>
        </button>
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "referrals" ? "active" : ""}`}
          onClick={() => setActiveTab("referrals")}
        >
          <Gift size={17} weight={activeTab === "referrals" ? "bold" : "regular"} />
          <span>Giới thiệu</span>
        </button>
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "ledger" ? "active" : ""}`}
          onClick={() => setActiveTab("ledger")}
        >
          <BookOpenText size={17} weight={activeTab === "ledger" ? "bold" : "regular"} />
          <span>Sổ cái &amp; Tracking</span>
        </button>
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "security" ? "active" : ""}`}
          onClick={() => setActiveTab("security")}
        >
          <ShieldWarning size={17} weight={activeTab === "security" ? "bold" : "regular"} />
          <span>Bảo mật</span>
        </button>
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "settings" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("settings");
            loadBoosterSettings();
          }}
        >
          <Percent size={17} weight={activeTab === "settings" ? "bold" : "regular"} />
          <span>Cấu hình &amp; Theme</span>
        </button>
        <button
          type="button"
          className={`admin-nav-tab-btn ${activeTab === "sync" || activeTab === "import" ? "active" : ""}`}
          onClick={() => {
            setActiveTab("sync");
            loadShopeeSyncConfig();
          }}
        >
          <CloudArrowUp size={17} weight={activeTab === "sync" || activeTab === "import" ? "bold" : "regular"} />
          <span>Đồng bộ đơn</span>
        </button>
      </div>

      <main className="admin-main">
        {activeTab === "users" && (
          <>
            <div className={design.titleBar}>
              <div><h1>Người dùng &amp; số dư</h1></div>
              <div className="admin-actions-area"><button type="button" className="admin-btn-secondary" onClick={refreshData} disabled={loading}><ArrowClockwise size={18} className={loading ? "animate-spin" : ""} />{loading ? "Đang tải…" : "Làm mới"}</button><button type="button" className="admin-btn-primary" onClick={exportToCsv}><DownloadSimple size={18} />Xuất CSV</button></div>
            </div>
            {/* Banner thông báo khi chưa có cấu hình Supabase */}
            {!isRealData && (
          <div className="admin-demo-alert">
            <span className="demo-alert-icon"><WarningCircle size={22} weight="fill" className="text-amber-600 shrink-0" /></span>
            <div className="demo-alert-text">
              <strong>Chế độ Demo</strong>
              <p>Chưa kết nối Supabase — kiểm tra <code>NEXT_PUBLIC_SUPABASE_URL</code> và <code>SUPABASE_SERVICE_ROLE_KEY</code>.</p>
            </div>
          </div>
        )}

        <section className="admin-kpi-grid" aria-label="Thống kê người dùng & số dư">
          <div className="admin-kpi-card">
            <span className="kpi-label">Người dùng</span>
            <strong className="kpi-value">{stats.totalUsers}</strong>
          </div>

          <div className="admin-kpi-card">
            <span className="kpi-label">Khách có thể rút</span>
            <strong className="kpi-value text-green">{formatVnd(stats.totalBalance)}</strong>
          </div>

          <div className="admin-kpi-card">
            <span className="kpi-label text-emerald-800 font-semibold">Lợi nhuận đã chốt</span>
            <strong className="kpi-value text-emerald-700">+{formatVnd(financialStats.dealHoanCompletedProfit)}</strong>
          </div>
        </section>

        {/* Filter Toolbar */}
        <section className="admin-filters-card">
          <div className="admin-search-box">
            <span className="admin-search-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Tìm tên, email, mã người dùng…"
              aria-label="Tìm kiếm người dùng"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="admin-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="admin-search-clear"
                title="Xóa tìm kiếm"
              >
                ×
              </button>
            )}
          </div>

          <div className="admin-filters-row">
            {/* Sắp xếp */}
            <div className="filter-group">
              <label htmlFor="admin-sort">Sắp xếp:</label>
              <select
                id="admin-sort"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as
                      | "smart_desc"
                      | "created_desc"
                      | "balance_desc"
                      | "balance_asc"
                      | "withdrawn_desc"
                      | "name_asc"
                  )
                }
                className="admin-select"
              >
                <option value="smart_desc">Mới nhất & số dư</option>
                <option value="created_desc">Mới nhất</option>
                <option value="balance_desc">Số dư khả dụng cao nhất ↓</option>
                <option value="balance_asc">Số dư thấp nhất ↑</option>
                <option value="withdrawn_desc">Đã rút nhiều nhất ↓</option>
                <option value="name_asc">Tên A → Z</option>
              </select>
            </div>

            <div className="filter-count-badge">
              Hiển thị: <b>{filteredUsers.length}</b> / {users.length} user
            </div>
          </div>
        </section>

        {/* User Table (Desktop & Mobile view) */}
        <section className="admin-table-container">
          {filteredUsers.length === 0 ? (
            <div className="admin-empty-state">
              <div className="empty-icon"><MagnifyingGlass size={36} weight="duotone" className="text-stone-400 mx-auto" /></div>
              <h3>Không tìm thấy người dùng nào phù hợp</h3>
              <p>Thử điều chỉnh từ khóa tìm kiếm hoặc bỏ các điều kiện lọc để xem danh sách.</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setBankFilter("all");
                  setBalanceFilter("all");
                }}
                className="admin-btn-secondary"
              >
                Đặt lại tất cả bộ lọc
              </button>
            </div>
          ) : (
            <>
              <div className="table-responsive">
              <table className="admin-data-table" aria-label="Danh sách người dùng và số dư">
                <thead>
                  <tr>
                    <th scope="col" className="w-[38%]">Người dùng</th>
                    <th scope="col" className={`w-[16%] ${design.numeric}`}>Chờ hoàn</th>
                    <th scope="col" className={`w-[16%] ${design.numeric}`}>Đang khóa</th>
                    <th scope="col" className={`w-[16%] ${design.numeric}`}>Khả dụng</th>
                    <th scope="col" className="w-[14%] text-right"><span className={design.srOnly}>Thao tác</span></th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedUsers.map((u) => (
                    <tr key={u.id} className="admin-table-row">
                      {/* Cột 1: Người dùng */}
                      <td className="cell-user">
                        <div className="user-profile-cell">
                          <div className="user-avatar-wrap">
                            {u.avatarUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={u.avatarUrl} alt={u.fullName} className="user-avatar-img" />
                            ) : (
                              <div className="user-avatar-fallback">{initials(u.fullName)}</div>
                            )}
                            {u.role === "admin" && (
                              <span className="badge-admin-crown" title="Quản trị viên">
                                <Crown size={13} weight="fill" className="text-amber-500 inline" />
                              </span>
                            )}
                          </div>
                          <div className="user-cell-texts">
                            <span className="user-name-text">{u.fullName}</span>
                            <span className="user-email-text">{u.email}</span>
                          </div>
                        </div>
                      </td>

                      {/* Cột 2: Tiền chờ hoàn */}
                      <td className={design.numeric}>
                        {u.pendingBalance > 0 ? (
                          <strong className="text-stone-900 font-bold">{formatVnd(u.pendingBalance)}</strong>
                        ) : (
                          <span className="text-stone-400">0đ</span>
                        )}
                      </td>

                      {/* Cột 3: Thưởng đang khóa */}
                      <td className={design.numeric}>
                        {(u.lockedBalance ?? 0) > 0 ? (
                          <strong className="text-amber-700 font-bold">{formatVnd(u.lockedBalance ?? 0)}</strong>
                        ) : (
                          <span className="text-stone-400">0đ</span>
                        )}
                      </td>

                      {/* Cột 4: Số dư khả dụng */}
                      <td className={design.numeric}>
                        {u.balance > 0 ? (
                          <strong className="text-[#109452] font-bold">{formatVnd(u.balance)}</strong>
                        ) : (
                          <span className="text-stone-400">0đ</span>
                        )}
                      </td>

                      {/* Cột 4: Thao tác */}
                      <td className="cell-actions text-right">
                        <div className="actions-cluster">
                          <button
                            type="button"
                            onClick={() => openUserDetail(u)}
                            className="btn-action-detail"
                            title="Xem hồ sơ & đối soát chi tiết"
                          >
                            Chi tiết <CaretRight size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Thanh phân trang */}
            <div className="admin-pagination-bar">
              <div className="pagination-info">
                <span>
                  Hiển thị <b>{filteredUsers.length > 0 ? startIndex + 1 : 0}</b>–
                  <b>{endIndex}</b> trên <b>{filteredUsers.length}</b> người dùng
                </span>
                <div className="pagination-size-wrap">
                  <label htmlFor="pageSizeSelect">Số hàng / trang:</label>
                  <select
                    id="pageSizeSelect"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="pagination-select"
                  >
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </div>
              </div>

              <div className="pagination-controls">
                <button
                  type="button"
                  onClick={() => handlePageChange(1)}
                  disabled={safeCurrentPage === 1}
                  className="pagination-btn pagination-nav"
                  title="Trang đầu"
                >
                  «
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(Math.max(1, safeCurrentPage - 1))}
                  disabled={safeCurrentPage === 1}
                  className="pagination-btn pagination-nav"
                  title="Trang trước"
                >
                  ‹ Trước
                </button>

                <div className="pagination-pages">
                  {getPageNumbers(safeCurrentPage, totalPages).map((page, idx) =>
                    page === "..." ? (
                      <span key={`ellipsis-${idx}`} className="pagination-ellipsis">
                        …
                      </span>
                    ) : (
                      <button
                        key={`page-${page}`}
                        type="button"
                        onClick={() => handlePageChange(Number(page))}
                        className={`pagination-btn pagination-num ${
                          safeCurrentPage === page ? "active" : ""
                        }`}
                      >
                        {page}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handlePageChange(Math.min(totalPages, safeCurrentPage + 1))}
                  disabled={safeCurrentPage === totalPages}
                  className="pagination-btn pagination-nav"
                  title="Trang sau"
                >
                  Sau ›
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(totalPages)}
                  disabled={safeCurrentPage === totalPages}
                  className="pagination-btn pagination-nav"
                  title="Trang cuối"
                >
                  »
                </button>
              </div>
            </div>
          </>
        )}
        </section>
        </>
        )}

        {activeTab === "withdrawals" && (
          <section className="admin-withdrawals-section">
            {/* Header & Actions */}
            <div className={design.titleBar}>
              <div>
                <h1>Duyệt lệnh rút tiền</h1>
              </div>
              <div className="admin-actions-area">
                <button
                  type="button"
                  className="admin-btn-secondary"
                  onClick={loadAllWithdrawals}
                  disabled={loadingAllWithdrawals}
                >
                  <ArrowClockwise size={18} className={loadingAllWithdrawals ? "animate-spin" : ""} />
                  {loadingAllWithdrawals ? "Đang tải…" : "Làm mới"}
                </button>
                <button
                  type="button"
                  className="admin-btn-primary"
                  onClick={exportWithdrawalsToCsv}
                >
                  <DownloadSimple size={18} />
                  Xuất CSV
                </button>
              </div>
            </div>

            {/* KPI Cards for Withdrawals */}
            <section className="admin-kpi-grid withdrawals-kpi-grid" aria-label="Thống kê rút tiền">
              <div className="admin-kpi-card">
                <span className="kpi-label">Lệnh chờ duyệt</span>
                <strong className={`kpi-value ${pendingWithdrawalsCount > 0 ? "text-amber-600" : ""}`}>
                  {pendingWithdrawalsCount} <span className="text-sm font-normal text-stone-500">lệnh</span>
                </strong>
              </div>

              <div className="admin-kpi-card">
                <span className="kpi-label">Lệnh bị từ chối</span>
                <strong className="kpi-value">
                  {rejectedWithdrawals.length} <span className="text-sm font-normal text-stone-500">lệnh</span>
                </strong>
              </div>

              <div className="admin-kpi-card">
                <span className="kpi-label">Lệnh đã chi trả</span>
                <strong className="kpi-value">
                  {completedWithdrawals.length} <span className="text-sm font-normal text-stone-500">lệnh</span>
                </strong>
              </div>

              <div className="admin-kpi-card">
                <span className="kpi-label">Số tiền đã chi trả</span>
                <strong className="kpi-value text-green">
                  {formatVnd(completedWithdrawalsSum)}
                </strong>
              </div>
            </section>

            {/* Filters Bar */}
            <section className="admin-filters-card">
              <div className="admin-search-box">
                <span className="admin-search-icon">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </span>
                <input
                  type="text"
                  placeholder="Tìm theo tên, email, STK, mã lệnh…"
                  aria-label="Tìm kiếm lệnh rút"
                  value={withdrawalSearch}
                  onChange={(e) => {
                    setWithdrawalSearch(e.target.value);
                    setWithdrawalPage(1);
                  }}
                  className="admin-search-input"
                />
                {withdrawalSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setWithdrawalSearch("");
                      setWithdrawalPage(1);
                    }}
                    className="admin-search-clear"
                    title="Xóa tìm kiếm"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="admin-filters-row">
                <div className="filter-group">
                  <label htmlFor="admin-w-status">Trạng thái:</label>
                  <select
                    id="admin-w-status"
                    value={withdrawalFilter}
                    onChange={(e) => {
                      setWithdrawalFilter(e.target.value as any);
                      setWithdrawalPage(1);
                    }}
                    className="admin-select"
                  >
                    <option value="all">Tất cả ({allWithdrawals.length})</option>
                    <option value="pending">Chờ duyệt ({pendingWithdrawalsCount})</option>
                    <option value="completed">Đã chi trả ({completedWithdrawals.length})</option>
                    <option value="rejected">Từ chối ({rejectedWithdrawals.length})</option>
                  </select>
                </div>

                <div className="filter-group">
                  <label htmlFor="admin-w-sort">Sắp xếp:</label>
                  <select
                    id="admin-w-sort"
                    value={withdrawalSort}
                    onChange={(e) => {
                      setWithdrawalSort(e.target.value as any);
                      setWithdrawalPage(1);
                    }}
                    className="admin-select"
                  >
                    <option value="created_desc">Mới nhất</option>
                    <option value="amount_desc">Số tiền cao nhất</option>
                    <option value="amount_asc">Số tiền thấp nhất</option>
                    <option value="created_asc">Cũ nhất</option>
                  </select>
                </div>

                <div className="filter-count-badge">
                  <b>{filteredWithdrawals.length}</b> / {allWithdrawals.length} lệnh
                </div>
              </div>
            </section>

            {/* Table of Withdrawals */}
            <section className="admin-table-container">
              {loadingAllWithdrawals && allWithdrawals.length === 0 ? (
                <div className="admin-empty-state">
                  <ArrowClockwise size={28} className="animate-spin inline-block mb-3 text-orange-500" />
                  <p>Đang tải danh sách yêu cầu rút tiền...</p>
                </div>
              ) : filteredWithdrawals.length === 0 ? (
                <div className="admin-empty-state">
                  <div className="empty-icon"><MagnifyingGlass size={36} weight="duotone" className="text-stone-400 mx-auto" /></div>
                  <h3>Không tìm thấy yêu cầu rút tiền nào</h3>
                  {allWithdrawals.length === 0 && (
                    <p>Chưa có yêu cầu rút tiền nào trong hệ thống.</p>
                  )}
                  {(withdrawalFilter !== "all" || withdrawalSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setWithdrawalSearch("");
                        setWithdrawalFilter("all");
                      }}
                      className="admin-btn-secondary"
                    >
                      Đặt lại bộ lọc
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="table-responsive">
                    <table className="admin-data-table" aria-label="Danh sách duyệt lệnh rút tiền">
                      <thead>
                        <tr>
                          <th scope="col">Thời gian</th>
                          <th scope="col">Thành viên</th>
                          <th scope="col" className={design.numeric}>Số tiền</th>
                          <th scope="col">Tài khoản nhận</th>
                          <th scope="col" className="text-center">Trạng thái</th>
                          <th scope="col" className="text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedWithdrawals.map((w) => {
                          const matchedUser = users.find((u) => u.id === w.userId || u.email.toLowerCase() === w.userEmail.toLowerCase());
                          const isApproving = approvingWithdrawalId === w.id;
                          return (
                            <tr key={w.id} className="admin-table-row">
                              {/* Cột 1: Thời gian */}
                              <td>
                                <div className="font-semibold text-stone-900 text-xs">
                                  {formatDate(w.createdAt)}
                                </div>
                              </td>

                              {/* Cột 2: Thành viên */}
                              <td className="cell-user">
                                <div className="user-profile-cell">
                                  <div className="user-avatar-wrap">
                                    {matchedUser?.avatarUrl ? (
                                      <img src={matchedUser.avatarUrl} alt={w.userName || w.userEmail} className="user-avatar-img" />
                                    ) : (
                                      <div className="user-avatar-fallback">{initials(w.userName || w.userEmail)}</div>
                                    )}
                                  </div>
                                  <div className="user-cell-texts">
                                    <span className="user-name-text">{w.userName || "Thành viên"}</span>
                                    <span className="user-email-text">{w.userEmail}</span>
                                  </div>
                                </div>
                              </td>

                              {/* Cột 3: Số tiền rút */}
                              <td className={design.numeric}>
                                <strong className="text-[#109452] text-sm font-bold">{formatVnd(w.amount)}</strong>
                              </td>

                              {/* Cột 4: Thông tin ngân hàng */}
                              <td className="cell-bank">
                                <div className="bank-cell-box">
                                  <div className="flex items-center gap-1.5 text-xs">
                                    <strong className="text-stone-900 font-semibold">{w.bankName}</strong>
                                    <span className="text-stone-300">·</span>
                                    <span className="text-[11px] font-medium text-stone-500 uppercase">{w.bankAccountName || w.userName}</span>
                                  </div>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className="font-mono text-xs font-semibold text-stone-800 tracking-wide">{w.bankAccountNo}</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setQrWithdrawal({
                                          id: w.id,
                                          amount: w.amount,
                                          bankName: w.bankName,
                                          bankAccountNo: w.bankAccountNo,
                                          bankAccountName: w.bankAccountName || w.userName,
                                          refCode: matchedUser?.refCode || w.id.slice(0, 8),
                                        })
                                      }
                                      className="btn-qr-mini"
                                      title="Tạo mã VietQR kèm số tiền rút"
                                    >
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                        <rect x="3" y="3" width="7" height="7" rx="1.5"></rect>
                                        <rect x="14" y="3" width="7" height="7" rx="1.5"></rect>
                                        <rect x="14" y="14" width="7" height="7" rx="1.5"></rect>
                                        <rect x="3" y="14" width="7" height="7" rx="1.5"></rect>
                                      </svg>
                                      <span>Mã QR</span>
                                    </button>
                                  </div>
                                </div>
                              </td>

                              {/* Cột 5: Trạng thái */}
                              <td className="text-center">
                                {w.status === "pending" && (
                                  <span className="w-badge w-pending">
                                    <Clock size={11} weight="bold" />
                                    <span>Chờ duyệt</span>
                                  </span>
                                )}
                                {w.status === "completed" && (
                                  <span className="w-badge w-completed">
                                    <CheckCircle size={11} weight="fill" />
                                    <span>Đã chi trả</span>
                                  </span>
                                )}
                                {w.status === "rejected" && (
                                  <span className="w-badge w-rejected">
                                    <XCircle size={11} weight="fill" />
                                    <span>Từ chối</span>
                                  </span>
                                )}
                              </td>

                              {/* Cột 6: Thao tác duyệt */}
                              <td className="cell-actions text-right">
                                {w.status === "pending" ? (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isApproving}
                                      onClick={() => handleApproveWithdrawalDirect(w, "completed")}
                                      className="btn-approve-direct"
                                      title="Xác nhận đã chuyển tiền thành công"
                                    >
                                      {isApproving ? "Đang xử lý…" : (
                                        <>
                                          <Check size={13} weight="bold" />
                                          <span>Duyệt</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isApproving}
                                      onClick={() => handleApproveWithdrawalDirect(w, "rejected")}
                                      className="btn-reject-direct"
                                      title="Từ chối yêu cầu và hoàn tiền về ví"
                                    >
                                      <X size={13} weight="bold" />
                                      <span>Từ chối</span>
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-end">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteWithdrawalDirect(w)}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-xs text-stone-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                                      title="Xóa lệnh rút tiền này khỏi hệ thống"
                                    >
                                      <Trash size={12} weight="bold" />
                                      <span>Xóa</span>
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Bar for Withdrawals */}
                  <div className="admin-pagination-bar">
                    <div className="pagination-info">
                      <span>
                        Hiển thị <b>{filteredWithdrawals.length === 0 ? 0 : (safeWithdrawalPage - 1) * withdrawalPageSize + 1}–{Math.min(safeWithdrawalPage * withdrawalPageSize, filteredWithdrawals.length)}</b> / <b>{filteredWithdrawals.length}</b> lệnh
                      </span>
                      <div className="pagination-size-wrap">
                        <label htmlFor="w-page-size">Số dòng:</label>
                        <select
                          id="w-page-size"
                          value={withdrawalPageSize}
                          onChange={(e) => {
                            setWithdrawalPageSize(Number(e.target.value));
                            setWithdrawalPage(1);
                          }}
                          className="pagination-select"
                        >
                          <option value={5}>5</option>
                          <option value={10}>10</option>
                          <option value={20}>20</option>
                          <option value={50}>50</option>
                        </select>
                      </div>
                    </div>

                    {totalWithdrawalPages > 1 && (
                      <div className="pagination-controls">
                        <button
                          type="button"
                          onClick={() => setWithdrawalPage(1)}
                          disabled={safeWithdrawalPage === 1}
                          className="pagination-btn pagination-nav"
                          title="Trang đầu"
                        >
                          «
                        </button>
                        <button
                          type="button"
                          onClick={() => setWithdrawalPage((p) => Math.max(1, p - 1))}
                          disabled={safeWithdrawalPage === 1}
                          className="pagination-btn pagination-nav"
                          title="Trang trước"
                        >
                          ‹ Trước
                        </button>
                        <div className="pagination-pages">
                          {getPageNumbers(safeWithdrawalPage, totalWithdrawalPages).map((page, idx) =>
                            page === "..." ? (
                              <span key={`w-ellipsis-${idx}`} className="pagination-ellipsis">
                                …
                              </span>
                            ) : (
                              <button
                                key={`w-page-${page}`}
                                type="button"
                                onClick={() => setWithdrawalPage(Number(page))}
                                className={`pagination-btn pagination-num ${
                                  safeWithdrawalPage === page ? "active" : ""
                                }`}
                              >
                                {page}
                              </button>
                            )
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setWithdrawalPage((p) => Math.min(totalWithdrawalPages, p + 1))}
                          disabled={safeWithdrawalPage === totalWithdrawalPages}
                          className="pagination-btn pagination-nav"
                          title="Trang sau"
                        >
                          Sau ›
                        </button>
                        <button
                          type="button"
                          onClick={() => setWithdrawalPage(totalWithdrawalPages)}
                          disabled={safeWithdrawalPage === totalWithdrawalPages}
                          className="pagination-btn pagination-nav"
                          title="Trang cuối"
                        >
                          »
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          </section>
        )}

        {activeTab === "settings" && (
          <section className="admin-settings-section">
            {/* Header & Actions chuẩn style titleBar của tab Người dùng */}
            <div className={design.titleBar}>
              <div>
                <h1>Cấu hình tỷ lệ hoàn tiền</h1>
              </div>
              <div className="admin-actions-area">
                <button
                  type="button"
                  className="admin-btn-primary"
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                >
                  {savingSettings ? (
                    <>
                      <ArrowClockwise size={18} className="animate-spin" />
                      <span>Đang lưu…</span>
                    </>
                  ) : (
                    <>
                      <FloppyDisk size={18} weight="bold" />
                      <span>Lưu thay đổi</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* 2 Card thống kê cân đối chuẩn style admin-kpi-grid của tab Người dùng */}
            <section className="admin-kpi-grid settings-kpi-grid" aria-label="Cấu hình tỷ lệ hoàn tiền">
              {/* Cột 1: % Hoàn tiền cho khách */}
              <div className="admin-kpi-card">
                <span className="kpi-label">Tỷ lệ hoàn tiền cho khách</span>
                <div className="flex items-center gap-2 mt-1 h-[46px]">
                  <input
                    type="number"
                    step="0.1"
                    min="50.0"
                    max="98.0"
                    value={boosterSettings.userCashbackPercent ?? 88.0}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      const safeVal = isNaN(val) ? 88.0 : Math.max(50.0, Math.min(98.0, Number(val.toFixed(1))));
                      setBoosterSettings((prev) => ({
                        ...prev,
                        userCashbackPercent: safeVal,
                        safetyMarginPercent: Number((100 - safeVal).toFixed(1)),
                      }));
                    }}
                    className="kpi-value text-[#ee4c23] bg-stone-50 hover:bg-white focus:bg-white border border-[#dfe5ed] focus:border-[#ee4c23] rounded-lg px-3 w-32 h-[42px] outline-none transition-all text-left"
                  />
                  <span className="text-xl font-bold text-[#ee4c23]">%</span>
                </div>
              </div>

              {/* Cột 2: % Lợi nhuận DealHoàn giữ lại */}
              <div className="admin-kpi-card">
                <span className="kpi-label">DealHoàn giữ lại</span>
                <div className="flex items-center gap-2.5 mt-1 h-[46px]">
                  <strong className="kpi-value text-green">
                    {(100 - (boosterSettings.userCashbackPercent ?? 88.0)).toFixed(1)}%
                  </strong>
                </div>
              </div>
            </section>

            {/* Thanh hiển thị phân bổ tổng thể chuẩn style card trắng viền nhẹ */}
            <div className="bg-white border border-[#dfe5ed] rounded-xl p-6 mb-6">
              <div className="flex justify-between items-center text-xs font-semibold text-[#657084] mb-3">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#ee4c23]"></span>
                  <span className="text-stone-700">Khách nhận:</span>
                  <strong className="text-[#ee4c23] text-sm">{(boosterSettings.userCashbackPercent ?? 88.0).toFixed(1)}%</strong>
                </span>
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#109452]"></span>
                  <span className="text-stone-700">DealHoàn giữ:</span>
                  <strong className="text-[#109452] text-sm">{(100 - (boosterSettings.userCashbackPercent ?? 88.0)).toFixed(1)}%</strong>
                </span>
              </div>
              <div className="w-full h-3 bg-[#eef2f6] rounded-full overflow-hidden flex">
                <div
                  style={{ width: `${boosterSettings.userCashbackPercent ?? 88.0}%` }}
                  className="h-full bg-[#ee4c23] transition-all duration-300"
                ></div>
                <div
                  style={{ width: `${100 - (boosterSettings.userCashbackPercent ?? 88.0)}%` }}
                  className="h-full bg-[#109452] transition-all duration-300"
                ></div>
              </div>
            </div>

            <AdminThemeSettingsCard
              siteTheme={siteTheme}
              saving={savingTheme}
              onSelectTheme={handleSelectSiteTheme}
            />

            <AdminMusicSettingsCard
              music={siteTheme.music}
              saving={savingMusic}
              onChange={(nextMusic) =>
                setSiteTheme((prev) => ({
                  ...prev,
                  music: nextMusic,
                }))
              }
              onSave={handleSaveSiteMusic}
              getHeaders={getAdminFetchHeaders}
              onToast={(msg) => {
                setToastMsg(msg);
                setTimeout(() => setToastMsg(null), 4000);
              }}
            />

            <AdminFacebookAutoPostCard
              getHeaders={getAdminFetchHeaders}
              onToast={(msg) => {
                setToastMsg(msg);
                setTimeout(() => setToastMsg(null), 4000);
              }}
            />

            <AdminZaloBotCard
              getHeaders={getAdminFetchHeaders}
              onToast={(msg) => {
                setToastMsg(msg);
                setTimeout(() => setToastMsg(null), 4000);
              }}
            />

            <AdminReferralSettingsCard
              referralSettings={referralSettings}
              userCashbackPercent={boosterSettings.userCashbackPercent ?? 88.0}
              onChange={setReferralSettings}
            />
          </section>
        )}

        {activeTab === "referrals" && (
          <AdminReferralsTab
            getHeaders={getAdminFetchHeaders}
            onToast={(msg) => {
              setToastMsg(msg);
              setTimeout(() => setToastMsg(null), 4000);
            }}
          />
        )}

        {activeTab === "ledger" && (() => {
          const switcher = (
            <div className="inline-flex items-center p-1 rounded-lg bg-stone-100 border border-stone-200/80 flex-wrap">
              <button
                type="button"
                onClick={() => setLedgerSubTab("ledger")}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  ledgerSubTab === "ledger"
                    ? "bg-white text-stone-900 shadow-xs"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                Sổ cái tài chính
              </button>
              <button
                type="button"
                onClick={() => setLedgerSubTab("tracking")}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  ledgerSubTab === "tracking"
                    ? "bg-white text-stone-900 shadow-xs"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                Tracking Click &amp; Đơn
              </button>
            </div>
          );
          const handleToast = (msg: string) => {
            setToastMsg(msg);
            setTimeout(() => setToastMsg(null), 4000);
          };
          return ledgerSubTab === "tracking" ? (
            <AdminTrackingTab
              getHeaders={getAdminFetchHeaders}
              onToast={handleToast}
              headerSlot={switcher}
            />
          ) : (
            <AdminLedgerTab
              getHeaders={getAdminFetchHeaders}
              onToast={handleToast}
              headerSlot={switcher}
            />
          );
        })()}

        {activeTab === "security" && (
          <AdminSecurityTab getHeaders={getAdminFetchHeaders} />
        )}

        {(activeTab === "sync" || activeTab === "import") && (
          <section className="admin-import-container flex flex-col gap-4">
            {/* 1. THỐNG KÊ NHANH HOA HỒNG VÀ LỢI NHUẬN TỪ TẤT CẢ SÀN (ĐÃ LỌC BỎ ĐƠN 0Đ) */}
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-stone-200 bg-white shadow-xs">
                  <span className="text-xs font-semibold text-stone-500">Tổng hoa hồng</span>
                  <div className="text-xl font-black text-stone-900 mt-1">{formatVnd(financialStats.totalCommission)}</div>
                </div>
                <div className="p-4 rounded-xl border border-stone-200 bg-stone-50 shadow-xs">
                  <span className="text-xs font-semibold text-stone-600">Thực nhận sau thuế</span>
                  <div className="text-xl font-black text-stone-800 mt-1">{formatVnd(financialStats.totalNetCommission)}</div>
                </div>
                <div className="p-4 rounded-xl border border-orange-200 bg-orange-50/30 shadow-xs">
                  <span className="text-xs font-semibold text-orange-700">Tiền hoàn</span>
                  <div className="text-xl font-black text-orange-600 mt-1">{formatVnd(financialStats.totalCustomerCashback)}</div>
                </div>
                <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/50 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-800">DealHoàn nhận lại</span>
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">Lợi nhuận</span>
                  </div>
                  <div className="text-xl font-black text-emerald-700 mt-1">+{formatVnd(financialStats.realDealHoanProfit)}</div>
                </div>
              </div>

              {/* Xổ xuống tách chi tiết số tiền theo từng sàn */}
              <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowPlatformBreakdown((prev) => !prev)}
                  aria-expanded={showPlatformBreakdown}
                  className="w-full px-4 py-2 flex items-center justify-between gap-2 text-left text-xs font-semibold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {showPlatformBreakdown ? (
                      <CaretDown size={13} weight="bold" className="text-stone-500" />
                    ) : (
                      <CaretRight size={13} weight="bold" className="text-stone-500" />
                    )}
                    <span>Chi tiết theo từng sàn</span>
                    {platformFilter !== "all" && (
                      <span className="px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-orange-700 text-[10px] font-bold">
                        Đang lọc: {platformFilter}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] font-medium text-stone-400">
                    {showPlatformBreakdown ? "Thu gọn" : "Xem 4 sàn"}
                  </span>
                </button>

                {showPlatformBreakdown && (
                  <div className="border-t border-stone-100 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-stone-50/80 text-stone-500 border-b border-stone-100">
                          <th className="text-left font-semibold px-4 py-2">Sàn</th>
                          <th className="text-right font-semibold px-3 py-2 whitespace-nowrap">Số đơn</th>
                          <th className="text-right font-semibold px-3 py-2 whitespace-nowrap">Tổng hoa hồng</th>
                          <th className="text-right font-semibold px-3 py-2 whitespace-nowrap">Thực nhận sau thuế</th>
                          <th className="text-right font-semibold px-3 py-2 whitespace-nowrap">Tiền hoàn</th>
                          <th className="text-right font-semibold px-4 py-2 whitespace-nowrap">DealHoàn nhận lại</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {platformBreakdownStats.map((row) => {
                          const isActive = platformFilter === row.key;
                          return (
                            <tr
                              key={row.key}
                              onClick={() =>
                                setPlatformFilter((prev) => (prev === row.key ? "all" : row.key))
                              }
                              title={isActive ? "Bấm để bỏ lọc sàn này" : `Bấm để lọc đơn ${row.key}`}
                              className={`cursor-pointer transition-colors ${
                                isActive ? "bg-orange-50/60" : "hover:bg-stone-50"
                              }`}
                            >
                              <td className="px-4 py-2.5 font-bold text-stone-800 whitespace-nowrap">
                                <span className="inline-flex items-center gap-2">
                                  <span className={`w-2 h-2 rounded-full ${row.dot}`} />
                                  <span>{row.key}</span>
                                  {isActive && (
                                    <span className="text-[10px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">
                                      Đang lọc
                                    </span>
                                  )}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold text-stone-600 tabular-nums whitespace-nowrap">
                                {row.orderCount}
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-stone-900 tabular-nums whitespace-nowrap">
                                {formatVnd(row.totalCommission)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-stone-700 tabular-nums whitespace-nowrap">
                                {formatVnd(row.totalNetCommission)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-bold text-orange-600 tabular-nums whitespace-nowrap">
                                {formatVnd(row.totalCustomerCashback)}
                              </td>
                              <td className="px-4 py-2.5 text-right font-black text-emerald-700 tabular-nums whitespace-nowrap">
                                +{formatVnd(row.profit)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* 2. ĐỒNG BỘ TỰ ĐỘNG 4 SÀN (SHOPEE & SHOPEEFOOD · TIKTOK SHOP · LAZADA) + DỰ PHÒNG THỦ CÔNG */}
            {(() => {
              const extInstalled = Boolean(extSyncStatus?.installed);
              const extLoginRequired = extInstalled && extSyncStatus?.status === "shopee_login_required";
              const extSyncing = isTriggeringExtSync || Boolean(extSyncStatus?.syncing);
              const extInterval = extSyncStatus?.intervalMinutes ?? 30;
              const latestShopeeAt = extSyncStatus?.lastSyncAt || lastSyncAt;
              const latestShopeeTime = formatSyncTimeShort(latestShopeeAt);
              const nextShopeeTime =
                extInstalled && extInterval > 0 && extSyncStatus?.nextAlarmAt
                  ? formatSyncTimeShort(extSyncStatus.nextAlarmAt)
                  : "";
              const latestShopeeSummary = extSyncStatus?.lastMessage || lastSyncResult || "";

              return (
                <div className="flex flex-col gap-2.5">
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,.txt,.json"
                    onChange={handleCsvUpload}
                    className="hidden"
                  />

                  {/* 3 thẻ đồng bộ tự động gọn gàng, đồng nhất chiều cao & trạng thái */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    {/* Shopee & ShopeeFood */}
                    <div
                      className={`rounded-xl border px-4 py-3.5 shadow-xs flex items-center justify-between gap-3 transition-colors ${
                        extLoginRequired
                          ? "bg-red-50/40 border-red-200"
                          : "bg-white border-stone-200"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                            extLoginRequired
                              ? "bg-red-50 border-red-200 text-red-600"
                              : "bg-orange-50 border-orange-200 text-orange-600"
                          }`}
                        >
                          {extSyncing ? (
                            <ArrowClockwise size={17} weight="bold" className="animate-spin" />
                          ) : (
                            <Lightning size={17} weight="fill" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-stone-900 leading-tight truncate">
                            Shopee &amp; ShopeeFood
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
                            {extLoginRequired ? (
                              <>
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                                <span className="font-semibold text-red-600 truncate">Hết phiên Shopee</span>
                              </>
                            ) : extInstalled ? (
                              extInterval > 0 ? (
                                <>
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                  <span className="font-medium text-emerald-700 truncate">
                                    Tự động · {extInterval}p
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span className="w-1.5 h-1.5 rounded-full bg-stone-400 shrink-0" />
                                  <span className="font-medium text-stone-500 truncate">Extension · Thủ công</span>
                                </>
                              )
                            ) : (
                              <>
                                <span className="w-1.5 h-1.5 rounded-full bg-stone-300 shrink-0" />
                                <span className="font-medium text-stone-400 truncate">Chrome Extension · 30p</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {extLoginRequired && (
                          <a
                            href="https://affiliate.shopee.vn/report/conversion_report"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-stone-50 border border-red-200 text-red-700 text-xs font-semibold transition-colors"
                            title="Mở Shopee Affiliate để đăng nhập lại"
                          >
                            <ArrowSquareOut size={13} />
                            <span>Đăng nhập</span>
                          </a>
                        )}

                        {extInstalled ? (
                          <button
                            type="button"
                            onClick={handleTriggerExtSync}
                            disabled={extSyncing}
                            className="bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <ArrowClockwise
                              size={14}
                              weight="bold"
                              className={extSyncing ? "animate-spin" : ""}
                            />
                            <span>{extSyncing ? "Đang tải..." : "Đồng bộ"}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowManualSync((prev) => !prev)}
                            className="bg-orange-600 hover:bg-orange-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <CloudArrowUp size={14} weight="bold" />
                            <span>{showManualSync ? "Đóng" : "Nạp đơn"}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* TikTok Shop */}
                    <div className="bg-white rounded-xl border border-stone-200 px-4 py-3.5 shadow-xs flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-stone-900 text-white flex items-center justify-center shrink-0">
                          <ArrowClockwise size={17} weight="bold" className={isSyncingTikTok ? "animate-spin" : ""} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-stone-900 leading-tight truncate">TikTok Shop</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                            <span className="font-medium text-emerald-700 truncate">Tự động · 15p</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isSyncingTikTok}
                        onClick={async () => {
                          setIsSyncingTikTok(true);
                          setTikTokSyncResult(null);
                          try {
                            const res = await fetch("/api/admin/tiktok/sync", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.ok && data.success) {
                              setTikTokSyncResult({
                                success: true,
                                message: `TikTok Shop: khớp ${data.processed ?? 0}/${data.scanned ?? 0} đơn${(data.unmatched ?? 0) > 0 ? ` (${data.unmatched} thiếu mã)` : ""}.`,
                              });
                              void Promise.allSettled([reloadUsers(), loadShopeeSyncConfig()]);
                            } else {
                              setTikTokSyncResult({
                                success: false,
                                message: data.message || data.error || "Đồng bộ TikTok Shop thất bại.",
                              });
                            }
                          } catch {
                            setTikTokSyncResult({
                              success: false,
                              message: "Lỗi kết nối khi đồng bộ TikTok Shop.",
                            });
                          } finally {
                            setIsSyncingTikTok(false);
                          }
                        }}
                        className="bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                      >
                        <ArrowClockwise size={14} weight="bold" className={isSyncingTikTok ? "animate-spin" : ""} />
                        <span>{isSyncingTikTok ? "Đang tải..." : "Đồng bộ"}</span>
                      </button>
                    </div>

                    {/* Lazada */}
                    <div className="bg-white rounded-xl border border-stone-200 px-4 py-3.5 shadow-xs flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                          <ArrowClockwise size={17} weight="bold" className={isSyncingLazada ? "animate-spin" : ""} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-stone-900 leading-tight truncate">Lazada</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                            <span className="font-medium text-emerald-700 truncate">Tự động · 15p</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isSyncingLazada}
                        onClick={async () => {
                          setIsSyncingLazada(true);
                          setLazadaSyncResult(null);
                          try {
                            const res = await fetch("/api/admin/lazada/sync", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ daysBack: 30 }),
                            });
                            const data = await res.json().catch(() => ({}));
                            if (res.ok && data.success) {
                              setLazadaSyncResult({
                                success: true,
                                message: `Lazada: khớp ${data.processed ?? 0}/${data.scanned ?? 0} đơn${(data.unmatched ?? 0) > 0 ? ` (${data.unmatched} thiếu mã)` : ""}.`,
                              });
                              void Promise.allSettled([reloadUsers(), loadShopeeSyncConfig()]);
                            } else {
                              setLazadaSyncResult({
                                success: false,
                                message: data.message || data.error || "Đồng bộ Lazada thất bại.",
                              });
                            }
                          } catch {
                            setLazadaSyncResult({
                              success: false,
                              message: "Lỗi kết nối khi đồng bộ Lazada.",
                            });
                          } finally {
                            setIsSyncingLazada(false);
                          }
                        }}
                        className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                      >
                        <ArrowClockwise size={14} weight="bold" className={isSyncingLazada ? "animate-spin" : ""} />
                        <span>{isSyncingLazada ? "Đang tải..." : "Đồng bộ"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Thanh trạng thái đồng bộ Shopee/ShopeeFood + ngăn nạp thủ công dự phòng (thu gọn mặc định) */}
                  <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
                    <div className="px-4 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap text-stone-600">
                        {extLoginRequired ? (
                          <>
                            <WarningCircle size={15} weight="fill" className="text-red-500 shrink-0" />
                            <span className="font-semibold text-red-700">
                              Phiên Shopee Affiliate đã hết hạn — đăng nhập lại trên Chrome để tiếp tục tự đồng bộ.
                            </span>
                          </>
                        ) : (
                          <>
                            <Clock size={14} weight="bold" className="text-stone-400 shrink-0" />
                            <span className="font-semibold text-stone-700">Shopee + Food:</span>
                            <span className="text-stone-500 truncate max-w-[460px]" title={latestShopeeSummary}>
                              {latestShopeeSummary ||
                                (extInstalled
                                  ? "Sẵn sàng tự động đồng bộ Shopee & ShopeeFood qua Chrome Extension"
                                  : "Tự đồng bộ mỗi 30p khi mở Chrome có cài DealHoàn Sync")}
                            </span>
                            {latestShopeeTime && (
                              <span className="text-[11px] text-stone-400 whitespace-nowrap">
                                · Gần nhất: <b className="font-semibold text-stone-600">{latestShopeeTime}</b>
                              </span>
                            )}
                            {nextShopeeTime && (
                              <span className="text-[11px] text-stone-400 whitespace-nowrap">
                                · Kế tiếp: <b className="font-semibold text-emerald-700">{nextShopeeTime}</b>
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowManualSync((prev) => !prev)}
                        aria-expanded={showManualSync}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-stone-500 hover:text-stone-900 transition-colors cursor-pointer shrink-0"
                      >
                        {showManualSync ? (
                          <CaretDown size={13} weight="bold" />
                        ) : (
                          <CaretRight size={13} weight="bold" />
                        )}
                        <span>{showManualSync ? "Thu gọn nạp thủ công" : "Nạp thủ công (CSV / JSON)"}</span>
                      </button>
                    </div>

                    {showManualSync && (
                      <div className="border-t border-stone-100 bg-stone-50/70 p-3.5 grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {/* Dự phòng 1: Import CSV Shopee / ShopeeFood */}
                        <div className="bg-white rounded-xl border border-stone-200/90 p-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                              <FileCsv size={15} weight="bold" className="text-orange-600 shrink-0" />
                              <span>Nạp file CSV Shopee</span>
                            </div>
                            <p className="text-[11px] text-stone-500 mt-1 mb-0 leading-relaxed">
                              Dùng khi cần nạp lại báo cáo lịch sử hoặc khi mở Admin trên thiết bị không có Extension.
                            </p>
                            {csvUploadProgress && (
                              <div className="text-[11px] font-semibold text-orange-700 mt-1.5">
                                {csvUploadProgress}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => csvFileInputRef.current?.click()}
                            disabled={isUploadingCsv}
                            className="bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-700 disabled:opacity-50 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                          >
                            {isUploadingCsv ? (
                              <>
                                <ArrowClockwise size={14} weight="bold" className="animate-spin" />
                                <span>Đang nạp...</span>
                              </>
                            ) : (
                              <>
                                <FileCsv size={15} weight="bold" />
                                <span>Import CSV</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Dự phòng 2: Dán JSON ShopeeFood */}
                        <div className="bg-white rounded-xl border border-stone-200/90 p-3.5 flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                              <CloudArrowUp size={15} weight="bold" className="text-rose-600 shrink-0" />
                              <span>Nạp JSON ShopeeFood (dự phòng)</span>
                            </span>
                            <button
                              type="button"
                              onClick={openShopeeFoodReportTab}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                              <ArrowSquareOut size={12} />
                              <span>Mở JSON ShopeeFood</span>
                            </button>
                          </div>
                          <div className="flex items-stretch gap-2">
                            <textarea
                              rows={2}
                              value={foodJsonText}
                              onChange={(e) => setFoodJsonText(e.target.value)}
                              placeholder="Dán JSON báo cáo ShopeeFood (tenant=2) vào đây..."
                              className="flex-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-mono text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-rose-400 resize-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSyncFoodJson()}
                              disabled={isSyncingFoodJson || !foodJsonText.trim()}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
                            >
                              <CloudArrowUp size={14} weight="bold" />
                              <span>{isSyncingFoodJson ? "Đang nạp..." : "Nạp đơn"}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Thông báo kết quả đồng bộ gọn (chỉ hiện khi có thao tác, đều có nút đóng) */}
                  {extSyncResult && (
                    <div
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                        extSyncResult.success
                          ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                          : "bg-red-50 text-red-900 border border-red-200"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {extSyncResult.success ? (
                          <CheckCircle size={16} weight="fill" className="text-emerald-600 shrink-0" />
                        ) : (
                          <WarningCircle size={16} weight="fill" className="text-red-600 shrink-0" />
                        )}
                        <span>{extSyncResult.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExtSyncResult(null)}
                        className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                        aria-label="Đóng thông báo Extension"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {foodSyncResult && (
                    <div className="flex flex-col gap-2">
                      <div
                        className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                          foodSyncResult.success
                            ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                            : "bg-red-50 text-red-900 border border-red-200"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {foodSyncResult.success ? (
                            <CheckCircle size={16} weight="fill" className="text-emerald-600 shrink-0" />
                          ) : (
                            <WarningCircle size={16} weight="fill" className="text-red-600 shrink-0" />
                          )}
                          <span>{foodSyncResult.message}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFoodSyncResult(null)}
                          className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                          aria-label="Đóng thông báo ShopeeFood"
                        >
                          <X size={14} />
                        </button>
                      </div>

                      {((foodSyncResult.unmatchedOrders?.length || 0) > 0 || (foodSyncResult.failedOrders?.length || 0) > 0) && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col gap-1">
                          <div className="font-bold flex items-center gap-1.5 text-amber-900">
                            <WarningCircle size={15} weight="fill" className="text-amber-600 shrink-0" />
                            <span>Đơn ShopeeFood chưa khớp ví khách:</span>
                          </div>
                          <ul className="m-0 pl-5 flex flex-col gap-0.5">
                            {foodSyncResult.unmatchedOrders?.map((u) => (
                              <li key={`food-unmatched-${u.orderId}`}>
                                <b className="font-mono">{u.orderId}</b> · Sub_ID: <code className="bg-amber-100 px-1 rounded">{u.subId}</code> · {u.productName} · {formatVnd(u.commissionAmount)} ({u.orderedAt ? formatDate(u.orderedAt) : "—"})
                              </li>
                            ))}
                            {foodSyncResult.failedOrders?.map((f) => (
                              <li key={`food-failed-${f.orderId}`}>
                                <b className="font-mono">{f.orderId}</b> · Sub_ID: <code className="bg-amber-100 px-1 rounded">{f.subId}</code> · Lỗi: {f.error}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {csvUploadResult && (
                    <div className="flex flex-col gap-2">
                      <div
                        className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                          csvUploadResult.success
                            ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                            : "bg-red-50 text-red-900 border border-red-200"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {csvUploadResult.success ? (
                            <CheckCircle size={16} weight="fill" className="text-emerald-600 shrink-0" />
                          ) : (
                            <WarningCircle size={16} weight="fill" className="text-red-600 shrink-0" />
                          )}
                          <span>{csvUploadResult.message}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCsvUploadResult(null)}
                          className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                          aria-label="Đóng thông báo CSV"
                        >
                          <X size={14} />
                        </button>
                      </div>

                      {((csvUploadResult.unmatchedOrders?.length || 0) > 0 || (csvUploadResult.failedOrders?.length || 0) > 0) && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col gap-1">
                          <div className="font-bold flex items-center gap-1.5 text-amber-900">
                            <WarningCircle size={15} weight="fill" className="text-amber-600 shrink-0" />
                            <span>Đơn chưa khớp ví khách:</span>
                          </div>
                          <ul className="m-0 pl-5 flex flex-col gap-0.5">
                            {csvUploadResult.unmatchedOrders?.map((u) => (
                              <li key={`unmatched-${u.orderId}`}>
                                <b className="font-mono">{u.orderId}</b> · Sub_ID: <code className="bg-amber-100 px-1 rounded">{u.subId}</code> · {u.productName} · {formatVnd(u.commissionAmount)} ({u.orderedAt ? formatDate(u.orderedAt) : "—"})
                              </li>
                            ))}
                            {csvUploadResult.failedOrders?.map((f) => (
                              <li key={`failed-${f.orderId}`}>
                                <b className="font-mono">{f.orderId}</b> · Sub_ID: <code className="bg-amber-100 px-1 rounded">{f.subId}</code> · Lỗi: {f.error}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {tikTokSyncResult && (
                    <div
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                        tikTokSyncResult.success
                          ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                          : "bg-red-50 text-red-900 border border-red-200"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {tikTokSyncResult.success ? (
                          <CheckCircle size={16} weight="fill" className="text-emerald-600 shrink-0" />
                        ) : (
                          <WarningCircle size={16} weight="fill" className="text-red-600 shrink-0" />
                        )}
                        <span>{tikTokSyncResult.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTikTokSyncResult(null)}
                        className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                        aria-label="Đóng thông báo TikTok Shop"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  {lazadaSyncResult && (
                    <div
                      className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                        lazadaSyncResult.success
                          ? "bg-emerald-50 text-emerald-900 border border-emerald-200"
                          : "bg-red-50 text-red-900 border border-red-200"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {lazadaSyncResult.success ? (
                          <CheckCircle size={16} weight="fill" className="text-emerald-600 shrink-0" />
                        ) : (
                          <WarningCircle size={16} weight="fill" className="text-red-600 shrink-0" />
                        )}
                        <span>{lazadaSyncResult.message}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLazadaSyncResult(null)}
                        className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                        aria-label="Đóng thông báo Lazada"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 1b. KIỂM TOÁN TOÀN BỘ LỊCH SỬ ĐƠN HÀNG (PHÁT HIỆN & SỬA LỖI NHÂN ×1.000) */}
            {orderAudit && (
              <div
                className={`rounded-2xl border p-4 shadow-sm flex flex-col gap-3 ${
                  orderAudit.anomalies.length > 0
                    ? "bg-amber-50/80 border-amber-300"
                    : "bg-emerald-50/60 border-emerald-200"
                }`}
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    {orderAudit.anomalies.length > 0 ? (
                      <>
                        <WarningCircle size={18} weight="fill" className="text-amber-600 shrink-0" />
                        <span className="text-amber-950">
                          Quét toàn bộ {orderAudit.totalScanned} đơn lịch sử: phát hiện{" "}
                          {orderAudit.inflatedCount > 0 && (
                            <span className="text-red-700">
                              {orderAudit.inflatedCount} đơn bị nhân ×1.000 (dư {formatVnd(orderAudit.totalOvercredited)})
                            </span>
                          )}
                          {orderAudit.inflatedCount > 0 && orderAudit.warningCount > 0 ? " và " : ""}
                          {orderAudit.warningCount > 0 && (
                            <span>{orderAudit.warningCount} đơn cần kiểm tra lại</span>
                          )}
                        </span>
                      </>
                    ) : (
                      <>
                        <CheckCircle size={18} weight="fill" className="text-emerald-600 shrink-0" />
                        <span className="text-emerald-900">
                          Kiểm toán lịch sử: đã quét toàn bộ {orderAudit.totalScanned} đơn — 0 đơn bị lệch tiền hoàn
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isAuditingOrders}
                      onClick={() => void loadOrderAnomalyAudit()}
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                    >
                      {isAuditingOrders ? "Đang quét..." : "Quét lại toàn bộ"}
                    </button>
                    {orderAudit.inflatedCount > 0 && (
                      <button
                        type="button"
                        disabled={isFixingAnomalies}
                        onClick={() => void handleFixInflatedOrders()}
                        className="text-xs font-bold px-3.5 py-1.5 rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {isFixingAnomalies
                          ? "Đang điều chỉnh..."
                          : `Sửa tự động ${orderAudit.inflatedCount} đơn ×1.000`}
                      </button>
                    )}
                  </div>
                </div>

                {auditFixResult && (
                  <div
                    className={`px-3 py-2 rounded-lg text-xs font-semibold ${
                      auditFixResult.success
                        ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                        : "bg-red-100 text-red-900 border border-red-300"
                    }`}
                  >
                    {auditFixResult.message}
                  </div>
                )}

                {orderAudit.anomalies.length > 0 && (
                  <div className="overflow-x-auto bg-white rounded-xl border border-amber-200">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-amber-100/70 text-stone-700 border-b border-amber-200">
                          <th className="py-2 px-3 font-bold">Mã đơn / Sàn</th>
                          <th className="py-2 px-3 font-bold">Khách hàng</th>
                          <th className="py-2 px-3 font-bold text-right">Giá đơn</th>
                          <th className="py-2 px-3 font-bold text-right">Đang ghi nhận</th>
                          <th className="py-2 px-3 font-bold text-right">Mức đúng</th>
                          <th className="py-2 px-3 font-bold">Trạng thái & Ví</th>
                          <th className="py-2 px-3 font-bold text-right">Xử lý</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orderAudit.anomalies.map((a) => (
                          <tr key={`${a.platform}:${a.orderId}`} className="border-b border-stone-100 last:border-0">
                            <td className="py-2 px-3">
                              <div className="font-mono font-bold text-stone-900">{a.orderId}</div>
                              <div className="text-[11px] text-stone-500 truncate max-w-[200px]" title={a.productName}>
                                {a.platform} · {a.productName}
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-stone-800">{a.userName || a.userEmail || a.userId.slice(0, 8)}</div>
                              {a.userEmail && <div className="text-[11px] text-stone-500">{a.userEmail}</div>}
                            </td>
                            <td className="py-2 px-3 text-right font-semibold text-stone-800">{formatVnd(a.orderValue)}</td>
                            <td className="py-2 px-3 text-right">
                              <div className="font-bold text-red-600">{formatVnd(a.cashbackAmount)}</div>
                              <div className="text-[10px] text-stone-400">HH: {formatVnd(a.commissionAmount)}</div>
                            </td>
                            <td className="py-2 px-3 text-right">
                              {a.suggestedCashback !== null ? (
                                <>
                                  <div className="font-bold text-emerald-700">{formatVnd(a.suggestedCashback)}</div>
                                  <div className="text-[10px] text-stone-400">HH: {formatVnd(a.suggestedCommission || 0)}</div>
                                </>
                              ) : (
                                <span className="text-stone-400">Kiểm tra tay</span>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-stone-800">
                                {a.status === "pending" ? "Chờ duyệt" : a.status === "completed" ? "Đã duyệt" : "Đã hủy"}
                              </div>
                              <div className="text-[10px] text-stone-500">
                                KD: {formatVnd(a.walletBalance)} · Chờ: {formatVnd(a.walletPendingBalance)}
                                {!a.canAbsorbAdjustment && a.autoFixable ? " · ⚠️ Ví không đủ trừ" : ""}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right">
                              {a.autoFixable ? (
                                <button
                                  type="button"
                                  disabled={isFixingAnomalies}
                                  onClick={() => void handleFixInflatedOrders({ orderId: a.orderId, platform: a.platform })}
                                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700 disabled:opacity-50"
                                >
                                  Sửa về {formatVnd(a.suggestedCashback || 0)}
                                </button>
                              ) : (
                                <span className="text-[11px] text-amber-700 font-semibold">{a.anomalyType}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 2. ĐỐI SOÁT GIẢI NGÂN ĐA SÀN */}
            {(() => {
              const hasReconciliationFilter =
                platformFilter !== "all" ||
                orderStatusFilter !== "all" ||
                Boolean(payoutFromDate) ||
                Boolean(payoutToDate) ||
                selectedOrderIds.length > 0;
              return (
            <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs flex flex-col gap-3.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-sm font-bold text-stone-900 m-0 flex items-center gap-2">
                  <HandCoins size={18} weight="bold" className="text-emerald-600" />
                  <span>Đối soát giải ngân</span>
                </h4>
                {selectedOrderIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedOrderIds([])}
                    className="text-xs font-semibold text-stone-600 bg-stone-100 hover:bg-stone-200 px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    Bỏ chọn ({selectedOrderIds.length})
                  </button>
                )}
              </div>

              {/* Bộ lọc sàn, ngày đối soát & trạng thái */}
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5 items-end bg-stone-50/80 p-3 rounded-xl border border-stone-200/80">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Sàn</label>
                  <select
                    value={platformFilter}
                    onChange={(e) => {
                      setPlatformFilter(e.target.value as "all" | "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada");
                      setSelectedOrderIds([]);
                    }}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg font-semibold text-stone-800"
                  >
                    <option value="all">Tất cả</option>
                    <option value="Shopee">Shopee</option>
                    <option value="ShopeeFood">ShopeeFood</option>
                    <option value="TikTok Shop">TikTok Shop</option>
                    <option value="Lazada">Lazada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Lọc theo</label>
                  <select
                    value={payoutDateField}
                    onChange={(e) => setPayoutDateField(e.target.value as "completedAt" | "orderedAt")}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg font-semibold text-stone-800"
                  >
                    <option value="completedAt">Hoàn thành</option>
                    <option value="orderedAt">Ngày đặt</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Từ ngày</label>
                  <input
                    type="date"
                    value={payoutFromDate}
                    onChange={(e) => setPayoutFromDate(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Đến ngày</label>
                  <input
                    type="date"
                    value={payoutToDate}
                    onChange={(e) => setPayoutToDate(e.target.value)}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-500 mb-1">Trạng thái</label>
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value as "all" | "pending" | "completed" | "rejected")}
                    className="w-full h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg font-semibold text-stone-800"
                  >
                    <option value="all">Tất cả</option>
                    <option value="pending">Chờ duyệt</option>
                    <option value="completed">Đã duyệt</option>
                    <option value="rejected">Đã hủy</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPlatformFilter("all");
                      setPayoutFromDate("");
                      setPayoutToDate("");
                      setOrderStatusFilter("all");
                      setSelectedOrderIds([]);
                    }}
                    className="w-full h-9 px-3 text-xs font-semibold text-stone-600 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg transition-colors cursor-pointer"
                  >
                    Đặt lại
                  </button>
                </div>
              </div>

              {/* Chỉ hiện dữ liệu đối soát khi có bộ lọc hoặc đã tích chọn đơn */}
              {!hasReconciliationFilter ? (
                <div className="px-4 py-3 rounded-xl bg-stone-50/70 border border-dashed border-stone-200 text-xs text-stone-500 text-center">
                  Chọn sàn, ngày, trạng thái hoặc tích đơn bên dưới để xem đối soát.
                </div>
              ) : payoutReconciliation.orders.length === 0 ? (
                <div className="px-4 py-3 rounded-xl bg-stone-50/70 border border-dashed border-stone-200 text-xs text-stone-500 text-center">
                  Không có đơn chờ duyệt khớp bộ lọc.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-200">
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <span>
                        Khớp: <b className="text-stone-900">{payoutReconciliation.orders.length} đơn</b>
                      </span>
                      <span>
                        Sau thuế: <b className="text-stone-900">{formatVnd(payoutReconciliation.totalNetCommission)}</b>
                      </span>
                      <span>
                        Cộng ví: <b className="text-emerald-700">{formatVnd(payoutReconciliation.totalUserCashback)}</b>
                      </span>
                      <span>
                        Lãi: <b className="text-orange-600">+{formatVnd(payoutReconciliation.totalDealHoanProfit)}</b>
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isSettlingOrders}
                      onClick={handleBatchSettleOrders}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                    >
                      <CheckCircle size={15} weight="fill" />
                      <span>
                        {isSettlingOrders
                          ? "Đang duyệt…"
                          : `Duyệt ${payoutReconciliation.orders.length} đơn (+${formatVnd(payoutReconciliation.totalUserCashback)})`}
                      </span>
                    </button>
                  </div>

                  <div className="table-responsive">
                    <table className="admin-data-table" aria-label="Phân bổ giải ngân theo thành viên">
                      <thead>
                        <tr>
                          <th>Thành viên</th>
                          <th className="text-center">Số đơn</th>
                          <th>Mã đơn</th>
                          <th className="text-right">Sau thuế</th>
                          <th className="text-right">Cộng ví</th>
                          <th className="text-right">Lãi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payoutReconciliation.users.map((row) => {
                          const matchedUser = users.find((u) => row.userId && u.id.startsWith(row.userId));
                          return (
                            <tr key={row.userId} className="admin-table-row">
                              <td className="text-xs font-bold text-stone-900">
                                {matchedUser ? matchedUser.fullName || matchedUser.email : row.userId}
                              </td>
                              <td className="text-center text-xs font-semibold text-stone-700">{row.orderCount}</td>
                              <td className="font-mono text-[11px] text-stone-600">{row.orderIds.join(", ")}</td>
                              <td className="text-right text-xs font-semibold text-stone-700">{formatVnd(row.netCommission)}</td>
                              <td className="text-right text-xs font-black text-emerald-700 bg-emerald-50/50">
                                +{formatVnd(row.cashbackAmount)}
                              </td>
                              <td className="text-right text-xs font-bold text-orange-600">+{formatVnd(row.dealHoanProfit)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
              );
            })()}

            {/* 3. BẢNG ĐƠN HÀNG ĐA SÀN ĐÃ GHI NHẬN */}
            <div className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs flex flex-col gap-3.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-sm font-bold text-stone-900 m-0 flex items-center gap-2">
                  <Receipt size={18} weight="bold" className="text-orange-600" />
                  <span>Đơn đã ghi nhận ({displayedSyncedOrders.length}/{platformScopedOrders.length})</span>
                </h4>
                <button
                  type="button"
                  onClick={() => loadShopeeSyncConfig()}
                  className="text-xs bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold px-3 py-1.5 rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <ArrowClockwise size={14} weight="bold" />
                  <span>Làm mới</span>
                </button>
              </div>

              {displayedSyncedOrders.length === 0 ? (
                <div className="p-8 text-center bg-stone-50 rounded-xl border border-dashed border-stone-200 text-stone-500 text-sm">
                  <ShoppingCart size={40} weight="duotone" className="mx-auto mb-2 text-stone-400" />
                  <p className="font-bold text-stone-800">Không có đơn hàng nào khớp bộ lọc</p>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="admin-data-table" aria-label="Danh sách đơn hàng đa sàn">
                    <thead>
                      <tr>
                        <th className="w-8 text-center">
                          <input
                            type="checkbox"
                            aria-label="Chọn tất cả đơn chờ duyệt đang hiển thị"
                            checked={
                              displayedSyncedOrders.some((o) => o.status === "pending") &&
                              displayedSyncedOrders
                                .filter((o) => o.status === "pending")
                                .every((o) => selectedOrderIds.includes(o.orderId))
                            }
                            onChange={(e) => {
                              const pendingIds = displayedSyncedOrders
                                .filter((o) => o.status === "pending")
                                .map((o) => o.orderId);
                              if (e.target.checked) {
                                setSelectedOrderIds((prev) => Array.from(new Set([...prev, ...pendingIds])));
                              } else {
                                const removeSet = new Set(pendingIds);
                                setSelectedOrderIds((prev) => prev.filter((id) => !removeSet.has(id)));
                              }
                            }}
                          />
                        </th>
                        <th>Sàn</th>
                        <th>Mã đơn</th>
                        <th>Thành viên</th>
                        <th className="text-right">Hoa hồng</th>
                        <th className="text-right">Tiền hoàn</th>
                        <th className="text-center">Hoàn thành</th>
                        <th className="text-center">Trạng thái</th>
                        <th className="text-right">Thời gian đặt</th>
                        <th className="text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedSyncedOrders.map((ord, idx) => {
                        const matchedUser = users.find((u) => ord.userId && u.id.startsWith(ord.userId));
                        const userPercent = (boosterSettings.userCashbackPercent ?? 88) / 100;
                        const comm = Number(ord.commissionAmount) || 0;
                        const netComm = Math.round(comm * 0.89);
                        const customerCashback = Math.round(netComm * userPercent);
                        const completedLabel = extractShopeeCompletedLabel(ord);
                        const isChecked = selectedOrderIds.includes(ord.orderId);
                        const plat = ord.platform || "Shopee";
                        const platBadgeClass =
                          plat === "TikTok Shop"
                            ? "bg-stone-900 text-white"
                            : plat === "Lazada"
                            ? "bg-indigo-100 text-indigo-800"
                            : plat === "ShopeeFood"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-orange-100 text-orange-800";

                        return (
                          <tr key={`${plat}-${ord.orderId || idx}`} className={`admin-table-row ${isChecked ? "bg-emerald-50/40" : ""}`}>
                            <td className="text-center">
                              {ord.status === "pending" && (
                                <input
                                  type="checkbox"
                                  aria-label={`Chọn đơn ${ord.orderId}`}
                                  checked={isChecked}
                                  onChange={() => toggleOrderSelection(ord.orderId)}
                                />
                              )}
                            </td>
                            <td className="whitespace-nowrap">
                              <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${platBadgeClass}`}>
                                {plat}
                              </span>
                            </td>
                            <td className="font-mono text-xs font-bold text-stone-900">{ord.orderId}</td>
                            <td>
                              {matchedUser ? (
                                <div className="font-bold text-emerald-800 text-xs">
                                  {matchedUser.fullName || matchedUser.email}
                                </div>
                              ) : (
                                <span className="text-xs font-mono font-bold text-orange-700">{ord.subId}</span>
                              )}
                            </td>
                            <td className="text-right text-xs whitespace-nowrap">
                              <span className="font-semibold text-stone-800">{formatVnd(comm)}</span>
                              <span className="text-[11px] text-stone-500 font-medium ml-1.5">({formatVnd(netComm)})</span>
                            </td>
                            <td className="text-right text-xs font-black text-emerald-700 bg-emerald-50/50">
                              {ord.status === "rejected" ? (
                                <span className="font-semibold text-stone-400">—</span>
                              ) : (
                                `+${formatVnd(customerCashback)}`
                              )}
                            </td>
                            <td className="text-center text-xs text-stone-600 whitespace-nowrap">
                              {completedLabel || "—"}
                            </td>
                            <td className="text-center">
                              <span
                                className={`status-badge text-[11px] ${
                                  ord.status === "completed"
                                    ? "badge-active"
                                    : ord.status === "rejected"
                                    ? "badge-suspended"
                                    : "badge-pending"
                                }`}
                              >
                                {ord.status === "completed"
                                  ? "Đã duyệt"
                                  : ord.status === "rejected"
                                  ? "Đã hủy"
                                  : "Chờ duyệt"}
                              </span>
                            </td>
                            <td className="text-right text-xs text-stone-500 whitespace-nowrap">
                              {ord.orderedAt ? formatDate(ord.orderedAt) : "—"}
                            </td>
                            <td className="text-right whitespace-nowrap">
                              {ord.status === "pending" ? (
                                <button
                                  type="button"
                                  disabled={updatingOrderId === ord.orderId || isSettlingOrders}
                                  onClick={() => handleUpdateOrderStatus(ord.orderId, plat, "completed")}
                                  className="btn-approve-mini inline-flex items-center gap-1 disabled:opacity-50"
                                  title="Duyệt cộng tiền khả dụng cho thành viên ngay"
                                >
                                  <Check size={12} weight="bold" />
                                  <span>{updatingOrderId === ord.orderId ? "Đang duyệt..." : "Duyệt khả dụng"}</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-stone-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* MODAL CHI TIẾT NGƯỜI DÙNG */}
      {selectedUser && (
        <div className="admin-modal-backdrop" onClick={() => setSelectedUser(null)}>
          <div className="admin-modal-card" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="admin-modal-header">
              <div className="modal-user-header">
                <div className="modal-user-avatar">
                  {selectedUser.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={selectedUser.avatarUrl} alt={selectedUser.fullName} />
                  ) : (
                    <div className="user-avatar-fallback">{initials(selectedUser.fullName)}</div>
                  )}
                </div>
                <div>
                  <div className="modal-name-row">
                    <h3>{selectedUser.fullName}</h3>
                    <span className="modal-user-id">Mã: {selectedUser.refCode}</span>
                  </div>
                  <p className="modal-user-email">{selectedUser.email}</p>
                </div>
              </div>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setSelectedUser(null)}
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="admin-modal-body">
              {/* Section 1: Thống kê ví của User */}
              <div className="modal-section-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                <div className="modal-stat-box gray-box">
                  <span className="box-label">CHỜ NỀN TẢNG DUYỆT</span>
                  <span className="box-val gray-text">{formatVnd(selectedUser.pendingBalance)}</span>
                </div>
                <div className="modal-stat-box" style={{ background: "#fffbeb", borderColor: "#fde68a" }}>
                  <span className="box-label" style={{ color: "#b45309" }}>ĐANG KHÓA (THƯỞNG GT)</span>
                  <span className="box-val" style={{ color: "#b45309" }}>{formatVnd(selectedUser.lockedBalance ?? 0)}</span>
                </div>
                <div className="modal-stat-box green-box">
                  <span className="box-label">CÓ THỂ RÚT</span>
                  <span className="box-val green-text">{formatVnd(selectedUser.balance)}</span>
                </div>
              </div>

              {/* Section 2: Thông tin ngân hàng & QR Napas */}
              <div className="modal-card-block">
                <div className="block-title-row">
                  <div className="flex items-center gap-2">
                    <Bank size={20} weight="bold" className="text-orange-600" />
                    <h4 className="block-title">Tài Khoản Ngân Hàng</h4>
                  </div>
                  {selectedUser.isBankConfigured && (
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          `${selectedUser.bankName} - STK: ${selectedUser.bankAccountNo} - ${selectedUser.bankAccountName}`,
                          "Toàn bộ thông tin ngân hàng"
                        )
                      }
                      className="btn-copy-all flex items-center gap-1"
                    >
                      <Copy size={13} weight="bold" />
                      <span>Copy đầy đủ</span>
                    </button>
                  )}
                </div>

                {selectedUser.isBankConfigured ? (
                  <div className="bank-detail-grid">
                    <div className="bank-info-fields">
                      <div className="info-field">
                        <label>Ngân hàng nhận tiền:</label>
                        <div className="field-val highlight-bank">{selectedUser.bankName}</div>
                      </div>

                      <div className="info-field">
                        <label>Số tài khoản:</label>
                        <div className="field-val-copy-row">
                          <span className="field-stk">{selectedUser.bankAccountNo}</span>
                          <button
                            type="button"
                            onClick={() =>
                              copyToClipboard(selectedUser.bankAccountNo, "Số tài khoản", "modal-stk")
                            }
                            className="btn-copy-mini flex items-center gap-1"
                          >
                            {copiedId === "modal-stk" ? (
                              <>
                                <Check size={12} weight="bold" />
                                <span>Đã chép</span>
                              </>
                            ) : (
                              <span>Sao chép</span>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="info-field">
                        <label>Tên chủ tài khoản:</label>
                        <div className="field-val font-semibold">{selectedUser.bankAccountName}</div>
                      </div>

                      <div className="info-field">
                        <label>Cú pháp chuyển khoản gợi ý:</label>
                        <div className="field-val-copy-row">
                          <span className="field-note">DealHoan rut tien {selectedUser.refCode}</span>
                          <button
                            type="button"
                            onClick={() =>
                              copyToClipboard(
                                `DealHoan rut tien ${selectedUser.refCode}`,
                                "Cú pháp chuyển khoản"
                              )
                            }
                            className="btn-copy-mini"
                          >
                            Sao chép
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* VietQR Preview cho Admin quét app ngân hàng thanh toán tức thì */}
                    <div className="vietqr-box">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`https://img.vietqr.io/image/${getVietQrBankCode(
                          selectedUser.bankName
                        )}-${selectedUser.bankAccountNo}-compact2.png?addInfo=DealHoan%20${selectedUser.refCode}`}
                        alt="Mã VietQR"
                        className="vietqr-img"
                        loading="lazy"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-4 text-center text-stone-500 text-sm">
                    Không có thông tin
                  </div>
                )}
              </div>

              {/* Section 3: Điều chỉnh số dư Admin */}
              <div className="modal-card-block">
                <div className="block-title-row">
                  <div className="flex items-center gap-2">
                    <GearSix size={20} weight="bold" className="text-orange-600" />
                    <h4 className="block-title">Điều Chỉnh Số Dư</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdjustBalanceMode(!adjustBalanceMode)}
                    className="btn-toggle-adjust"
                  >
                    {adjustBalanceMode ? "Hủy điều chỉnh" : "Sửa số dư ví"}
                  </button>
                </div>

                {adjustBalanceMode && (
                  <div className="adjust-form">
                    <div className="adjust-grid">
                      <div className="form-group">
                        <label>Số dư khả dụng (VNĐ):</label>
                        <input
                          type="number"
                          value={newBalance}
                          onChange={(e) => setNewBalance(Number(e.target.value))}
                          className="admin-input"
                          step={1000}
                        />
                      </div>
                      <div className="form-group">
                        <label>Tiền chờ duyệt (VNĐ):</label>
                        <input
                          type="number"
                          min={0}
                          value={newPending}
                          onChange={(e) => setNewPending(Math.max(0, Number(e.target.value) || 0))}
                          className="admin-input"
                          step={1000}
                        />
                      </div>
                      <div className="form-group">
                        <label>Tiền đang khóa (VNĐ):</label>
                        <input
                          type="number"
                          min={0}
                          value={newLocked}
                          onChange={(e) => setNewLocked(Math.max(0, Number(e.target.value) || 0))}
                          className="admin-input"
                          step={1000}
                        />
                      </div>
                    </div>
                    <div className="form-group mt-2">
                      <label>Lý do:</label>
                      <input
                        type="text"
                        placeholder="Lý do điều chỉnh"
                        value={adjustNote}
                        onChange={(e) => setAdjustNote(e.target.value)}
                        className="admin-input"
                      />
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAdjustBalanceMode(false)}
                        className="admin-btn-secondary"
                      >
                        Đóng
                      </button>
                      <button
                        type="button"
                        disabled={isUpdatingUser}
                        onClick={handleSaveBalance}
                        className="admin-btn-primary"
                      >
                        {isUpdatingUser ? "Đang lưu..." : "Lưu thay đổi"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Section 4: Đơn Hàng Hoàn Tiền */}
              <div className="modal-card-block">
                <div
                  className={`block-title-row cursor-pointer select-none ${showOrdersDropdown ? "" : "mb-0"}`}
                  onClick={() => setShowOrdersDropdown(!showOrdersDropdown)}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ShoppingBag size={19} weight="bold" className="text-orange-600 shrink-0" />
                    <h4 className="block-title truncate">
                      Đơn Hàng Hoàn Tiền ({filteredUserOrders.length})
                    </h4>
                  </div>
                  <button
                    type="button"
                    className="text-stone-400 hover:text-stone-700 transition-transform duration-200 shrink-0"
                    style={{ transform: showOrdersDropdown ? "rotate(180deg)" : "rotate(0deg)" }}
                    aria-label={showOrdersDropdown ? "Đóng dropdown" : "Mở dropdown"}
                  >
                    <CaretDown size={18} weight="bold" />
                  </button>
                </div>

                {showOrdersDropdown && (() => {
                  if (loadingOrders) {
                    return <div className="p-4 text-center text-stone-500 text-sm">Đang tải danh sách đơn hàng...</div>;
                  }
                  if (filteredUserOrders.length === 0) {
                    return <div className="p-4 text-center text-stone-500 text-sm">Không có thông tin</div>;
                  }

                  const pendingCount = filteredUserOrders.filter((o) => o.status === "pending").length;
                  const completedCount = filteredUserOrders.filter((o) => o.status === "completed").length;
                  const rejectedCount = filteredUserOrders.filter((o) => o.status === "rejected").length;
                  const visibleOrders =
                    modalOrderFilter === "all"
                      ? filteredUserOrders
                      : filteredUserOrders.filter((o) => o.status === modalOrderFilter);

                  const filterOptions: Array<{
                    key: "all" | "pending" | "completed" | "rejected";
                    label: string;
                    count: number;
                  }> = [
                    { key: "all", label: "Tất cả", count: filteredUserOrders.length },
                    ...(pendingCount > 0 ? [{ key: "pending" as const, label: "Chờ duyệt", count: pendingCount }] : []),
                    ...(completedCount > 0 ? [{ key: "completed" as const, label: "Đã hoàn", count: completedCount }] : []),
                    ...(rejectedCount > 0 ? [{ key: "rejected" as const, label: "Bị hủy", count: rejectedCount }] : []),
                  ];

                  return (
                    <div className="space-y-2.5">
                      {filterOptions.length > 2 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-0.5 px-0.5">
                          {filterOptions.map((opt) => {
                            const active = modalOrderFilter === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                onClick={() => setModalOrderFilter(opt.key)}
                                className={`shrink-0 px-2.5 py-1 rounded-full text-[11.5px] font-semibold border transition-colors cursor-pointer ${
                                  active
                                    ? "bg-[#17212f] text-white border-[#17212f]"
                                    : "bg-white text-stone-600 border-stone-200 hover:border-stone-300"
                                }`}
                              >
                                {opt.label} ({opt.count})
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex flex-col gap-2.5">
                        {visibleOrders.map((ord) => {
                          const isRejected = ord.status === "rejected";
                          const isPending = ord.status === "pending";
                          const isCompleted = ord.status === "completed";
                          const platformLower = (ord.platform || "").toLowerCase();
                          const platformClass = platformLower.includes("tiktok")
                            ? "bg-zinc-900 text-white"
                            : platformLower.includes("lazada")
                              ? "bg-indigo-600 text-white"
                              : platformLower.includes("food")
                                ? "bg-rose-600 text-white"
                                : "bg-[#ee4d2d] text-white";
                          const displayNote = formatAdminOrderNote(ord.note, ord.status);
                          const cashbackVal = Number(ord.cashback_amount || 0);
                          const canApprove = isPending && cashbackVal > 0;

                          return (
                            <article
                              key={ord.id || ord.order_id}
                              className={`rounded-xl border bg-white p-3.5 transition-colors ${
                                isPending
                                  ? "border-amber-200/90 shadow-[0_1px_2px_rgba(245,158,11,0.06)]"
                                  : isRejected
                                    ? "border-stone-200/80 bg-stone-50/40"
                                    : "border-stone-200"
                              }`}
                            >
                              {/* Hàng 1: Sàn (trái) · Trạng thái (phải) */}
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 text-[10.5px] font-bold rounded-md whitespace-nowrap shrink-0 ${platformClass}`}
                                >
                                  {ord.platform}
                                </span>
                                <div className="shrink-0">
                                  {isCompleted && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      <CheckCircle size={11} weight="fill" />
                                      <span>Đã hoàn ví</span>
                                    </span>
                                  )}
                                  {isRejected && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-rose-50 text-rose-700 border border-rose-200">
                                      <XCircle size={11} weight="fill" />
                                      <span>Bị hủy</span>
                                    </span>
                                  )}
                                  {isPending && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-amber-50 text-amber-700 border border-amber-200">
                                      <Clock size={11} weight="bold" />
                                      <span>Chờ duyệt</span>
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Hàng 2: Tên sản phẩm full chiều ngang, gọn tối đa 2 dòng */}
                              <div
                                title={ord.product_name || "Sản phẩm hoàn tiền"}
                                className={`text-[13px] font-semibold leading-snug line-clamp-2 mt-2 ${
                                  isRejected ? "text-stone-500" : "text-stone-900"
                                }`}
                              >
                                {ord.product_name || "Sản phẩm hoàn tiền"}
                              </div>

                              {/* Hàng 3: Giá trị đơn + Thời gian (trái) · Tiền hoàn (phải) */}
                              <div className="flex items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-stone-100">
                                <div className="flex items-center gap-1.5 text-[11.5px] text-stone-500 min-w-0 flex-wrap tabular-nums">
                                  <span>
                                    Đơn <strong className="font-semibold text-stone-700">{formatVnd(ord.order_value || 0)}</strong>
                                  </span>
                                  <span className="text-stone-300">·</span>
                                  <span className="text-stone-400">{formatDate(ord.created_at || ord.ordered_at || "")}</span>
                                </div>
                                {!isRejected && (
                                  <span
                                    className={`shrink-0 tabular-nums whitespace-nowrap ${
                                      cashbackVal <= 0
                                        ? "text-xs font-semibold text-stone-400"
                                        : "text-[14px] font-extrabold text-emerald-600"
                                    }`}
                                  >
                                    {cashbackVal <= 0 ? "0đ" : `+${formatVnd(cashbackVal)}`}
                                  </span>
                                )}
                              </div>

                              {/* Hàng 4 (nếu có): Ghi chú + Nút duyệt gọn gàng 1 dòng */}
                              {(displayNote || canApprove) && (
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mt-2 pt-2 border-t border-dashed border-stone-100">
                                  {displayNote ? (
                                    <span
                                      className={`text-[11px] leading-relaxed ${
                                        isRejected
                                          ? "text-rose-600/80"
                                          : isPending
                                            ? "text-amber-700"
                                            : "text-stone-500"
                                      }`}
                                    >
                                      {displayNote}
                                    </span>
                                  ) : (
                                    <span />
                                  )}
                                  {canApprove && (
                                    <button
                                      type="button"
                                      disabled={updatingOrderId === ord.order_id}
                                      onClick={() =>
                                        handleUpdateOrderStatus(ord.order_id, ord.platform || "Shopee", "completed")
                                      }
                                      className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap w-full sm:w-auto shrink-0 border-0 cursor-pointer transition-colors disabled:opacity-50"
                                      title="Duyệt cộng tiền khả dụng cho đơn này"
                                    >
                                      <Check size={13} weight="bold" />
                                      <span>
                                        {updatingOrderId === ord.order_id ? "Đang duyệt..." : "Duyệt khả dụng"}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Section 5: Lịch sử các lệnh rút tiền */}
              <div className="modal-card-block">
                <div
                  className={`block-title-row cursor-pointer select-none ${showWithdrawalsDropdown ? "" : "mb-0"}`}
                  onClick={() => setShowWithdrawalsDropdown(!showWithdrawalsDropdown)}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Receipt size={19} weight="bold" className="text-orange-600 shrink-0" />
                    <h4 className="block-title truncate">
                      Lịch Sử Yêu Cầu Rút Tiền ({userWithdrawals.length})
                    </h4>
                  </div>
                  <button
                    type="button"
                    className="text-stone-400 hover:text-stone-700 transition-transform duration-200 shrink-0"
                    style={{ transform: showWithdrawalsDropdown ? "rotate(180deg)" : "rotate(0deg)" }}
                    aria-label={showWithdrawalsDropdown ? "Đóng dropdown" : "Mở dropdown"}
                  >
                    <CaretDown size={18} weight="bold" />
                  </button>
                </div>

                {showWithdrawalsDropdown && (
                  loadingWithdrawals ? (
                    <div className="p-4 text-center text-stone-500 text-sm">Đang tải lịch sử rút tiền...</div>
                  ) : userWithdrawals.length === 0 ? (
                    <div className="p-4 text-center text-stone-500 text-sm">
                      Không có thông tin
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {userWithdrawals.map((w) => (
                        <article key={w.id} className="rounded-xl border border-stone-200 bg-white p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[15px] font-extrabold text-rose-600 tabular-nums">
                              −{formatVnd(w.amount)}
                            </span>
                            {w.status === "completed" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle size={11} weight="fill" />
                                <span>Đã chuyển</span>
                              </span>
                            )}
                            {w.status === "rejected" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-rose-50 text-rose-700 border border-rose-200">
                                <XCircle size={11} weight="fill" />
                                <span>Bị từ chối</span>
                              </span>
                            )}
                            {w.status === "pending" && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-amber-50 text-amber-700 border border-amber-200">
                                <Clock size={11} weight="bold" />
                                <span>Chờ xử lý</span>
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-stone-600 mt-1.5 leading-relaxed">
                            {w.bank_name} · <strong className="font-mono text-stone-800">{w.bank_account_no}</strong>{" "}
                            <span className="text-stone-500">({w.bank_account_name})</span>
                          </div>
                          <div className="text-[11px] text-stone-400 mt-1">{formatDate(w.created_at)}</div>
                          {w.note && !/napas/i.test(w.note) && (
                            <div className="text-[11px] text-stone-500 mt-1">Ghi chú: {w.note}</div>
                          )}

                          {(w.bank_account_no || w.status === "pending") && (
                            <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-stone-100">
                              {w.bank_account_no ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQrWithdrawal({
                                      id: w.id,
                                      amount: w.amount,
                                      bankName: w.bank_name,
                                      bankAccountNo: w.bank_account_no,
                                      bankAccountName: w.bank_account_name,
                                      refCode: selectedUser?.refCode || w.id.slice(0, 8),
                                    })
                                  }
                                  className="btn-qr-mini"
                                  title="Tạo mã VietQR kèm số tiền rút"
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="3" width="7" height="7" rx="1.5"></rect>
                                    <rect x="14" y="3" width="7" height="7" rx="1.5"></rect>
                                    <rect x="14" y="14" width="7" height="7" rx="1.5"></rect>
                                    <rect x="3" y="14" width="7" height="7" rx="1.5"></rect>
                                  </svg>
                                  <span>Mã VietQR</span>
                                </button>
                              ) : (
                                <span />
                              )}
                              {w.status === "pending" && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateWithdrawalStatus(w.id, "completed")}
                                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold border-0 cursor-pointer"
                                    title="Xác nhận đã chuyển tiền thành công"
                                  >
                                    <Check size={12} weight="bold" />
                                    <span>Duyệt</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateWithdrawalStatus(w.id, "rejected")}
                                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold border-0 cursor-pointer"
                                    title="Từ chối lệnh rút tiền này"
                                  >
                                    <X size={12} weight="bold" />
                                    <span>Từ chối</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="admin-modal-footer">
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="admin-btn-secondary"
              >
                Đóng cửa sổ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal VietQR cho Lệnh Rút Tiền Kèm Số Tiền Muốn Rút */}
      {qrWithdrawal && (
        <div className="admin-modal-backdrop" onClick={() => setQrWithdrawal(null)}>
          <div
            className="admin-modal-dialog"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <div>
                <h3 className="modal-user-name">Mã VietQR Rút Tiền</h3>
                <p className="modal-user-email">
                  Số tiền cần chuyển: <b className="text-emerald-700 text-sm">{formatVnd(qrWithdrawal.amount)}</b>
                </p>
              </div>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setQrWithdrawal(null)}
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <div className="admin-modal-body text-center p-4">
              <div className="vietqr-box mx-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`https://img.vietqr.io/image/${getVietQrBankCode(
                    qrWithdrawal.bankName
                  )}-${qrWithdrawal.bankAccountNo}-compact2.png?amount=${
                    qrWithdrawal.amount
                  }&addInfo=DealHoan%20rut%20tien%20${encodeURIComponent(qrWithdrawal.refCode || qrWithdrawal.id.slice(0, 8))}`}
                  alt={`Mã VietQR ${qrWithdrawal.amount}`}
                  className="vietqr-img"
                  loading="lazy"
                />
              </div>

              <div className="mt-3 text-xs text-stone-600 space-y-1.5 bg-stone-50 p-3 rounded-xl border border-stone-200 text-left">
                <div className="flex justify-between items-center">
                  <span className="text-stone-500">Ngân hàng:</span>
                  <span className="font-semibold text-stone-800">{qrWithdrawal.bankName}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-stone-500">Số tài khoản:</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-stone-900">{qrWithdrawal.bankAccountNo}</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(qrWithdrawal.bankAccountNo, "Số tài khoản")}
                      className="text-orange-600 font-semibold text-[11px] hover:underline"
                    >
                      Sao chép
                    </button>
                  </div>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-stone-500">Chủ tài khoản:</span>
                  <span className="font-semibold text-stone-800 uppercase">{qrWithdrawal.bankAccountName}</span>
                </div>
                <div className="flex justify-between items-center border-t border-stone-200 pt-1.5 mt-1">
                  <span className="text-stone-500">Số tiền:</span>
                  <span className="font-black text-emerald-700 text-sm">{formatVnd(qrWithdrawal.amount)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-stone-500">Nội dung:</span>
                  <span className="font-mono text-stone-700">DealHoan rut tien {qrWithdrawal.refCode || qrWithdrawal.id.slice(0, 8)}</span>
                </div>
              </div>
            </div>

            <div className="admin-modal-footer">
              <button
                type="button"
                onClick={() => setQrWithdrawal(null)}
                className="admin-btn-secondary"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
