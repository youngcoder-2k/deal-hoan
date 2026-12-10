"use client";

import React, { useState, useEffect, useRef, useId } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import Image from "next/image";
import { Wallet } from "@phosphor-icons/react/dist/csr/Wallet";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { Bank } from "@phosphor-icons/react/dist/csr/Bank";
import { ShoppingBag } from "@phosphor-icons/react/dist/csr/ShoppingBag";
import { CreditCard } from "@phosphor-icons/react/dist/csr/CreditCard";
import { X } from "@phosphor-icons/react/dist/csr/X";
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { Question } from "@phosphor-icons/react/dist/csr/Question";
import { CheckCircle } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { Info } from "@phosphor-icons/react/dist/csr/Info";
import { SignOut } from "@phosphor-icons/react/dist/csr/SignOut";
import { Copy } from "@phosphor-icons/react/dist/csr/Copy";
import { Gift } from "@phosphor-icons/react/dist/csr/Gift";
import { LockKey } from "@phosphor-icons/react/dist/csr/LockKey";
import { ShareNetwork } from "@phosphor-icons/react/dist/csr/ShareNetwork";
import { PhoneCall } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { FacebookLogo } from "@phosphor-icons/react/dist/csr/FacebookLogo";
import { ImageSquare } from "@phosphor-icons/react/dist/csr/ImageSquare";
import { SITE_CONTACT } from "@/lib/content/contact";
import type { ShareCardPayload } from "@/lib/share/share-card-content";
import s from "./account-wallet.module.css";
import type { User } from "@supabase/supabase-js";
import { getVietQrBankCode } from "@/lib/deals/vietqr";
import type { UserReferralSummary } from "@/lib/referral/types";
import { collectDeviceIdentity } from "@/lib/referral/device-fingerprint";
import { buildReferralLink, formatReferralCode } from "@/lib/referral/links";
import {
  fetchUserAccount,
  getCachedAccount,
  patchCachedAccount,
} from "@/lib/wallet/client-cache";

const ShareCardModal = dynamic(() => import("@/app/components/share-card-modal"), {
  ssr: false,
});

export interface WalletData {
  balance: number;
  pending_balance: number;
  locked_balance: number;
  total_withdrawn: number;
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
}

export interface WithdrawalItem {
  id: string;
  amount: number;
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
  status: "pending" | "completed" | "rejected";
  note?: string | null;
  created_at: string;
}

export interface CashbackOrderItem {
  id: string;
  order_id: string;
  platform: "Shopee" | "ShopeeFood" | "TikTok Shop" | "Lazada";
  product_name?: string | null;
  product_image?: string | null;
  order_value: number;
  cashback_amount: number;
  status: "tracking" | "pending" | "completed" | "rejected";
  note?: string | null;
  ordered_at: string;
  is_tracking_session?: boolean;
}

const VN_BANKS = [
  "Vietcombank (VCB)",
  "MB Bank (MBB)",
  "Techcombank (TCB)",
  "VietinBank (CTG)",
  "BIDV",
  "ACB",
  "VPBank",
  "TPBank",
  "Agribank",
  "Sacombank",
  "VIB",
  "HDBank",
  "SHB",
  "MSB",
  "OCB",
  "SeABank",
  "LPBank",
  "Nam A Bank",
  "Eximbank",
  "Bac A Bank",
  "PVcomBank",
  "BaoViet Bank",
  "Kienlongbank",
  "VietABank",
  "Saigonbank",
  "Shinhan Bank",
  "Woori Bank",
];

function formatVnd(amount: number) {
  return amount.toLocaleString("vi-VN") + "đ";
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted clipboard contexts
    }
  }
  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-9999px";
      textarea.style.left = "-9999px";
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

function formatDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("vi-VN", {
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
    return d.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function cleanProductTitle(raw: string): string {
  if (!raw) return "Sản phẩm mua qua DealHoàn";
  let title = raw.trim();
  // Bỏ hậu tố số lượng sản phẩm gộp "(+1 sp)"
  title = title.replace(/\(\+\d+\s*sp\)$/i, "").trim();
  // Bỏ tiền tố ngoặc vuông quảng cáo spam [CHÍNH HÃNG], [KHÔNG LED], ...
  title = title.replace(/^\[[^\]]+\]\s*/g, "").trim();
  // Nếu có thông số kỹ thuật phân tách bởi | thì lấy tên chính gọn gàng
  if (title.includes("|")) {
    const parts = title.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts[0] && parts[0].length >= 15) {
      title = parts[0];
    }
  }
  return title || raw;
}

function cleanUserNote(note?: string | null, status?: string): string | null {
  if (!note || status === "completed") return null;
  const lower = note.toLowerCase();
  // Lọc bỏ toàn bộ thuật ngữ nội bộ kế toán / kỹ thuật
  if (
    lower.includes("admin duyệt") ||
    lower.includes("giải ngân") ||
    lower.startsWith("đồng bộ từ riohub") ||
    lower.startsWith("đồng bộ từ báo cáo")
  ) return null;
  if (status === "rejected" || lower.includes("hủy") || lower.includes("từ chối")) {
    return "Đơn bị hủy hoặc không đủ điều kiện";
  }
  if (
    lower.includes("shopee ht") ||
    lower.includes("chờ đối soát") ||
    lower.includes("chờ shopee đối soát") ||
    lower.includes("shopee đang đối soát") ||
    lower.includes("t+15")
  ) {
    return "Chờ Shopee đối soát";
  }
  if (lower.includes("tra cứu")) {
    return "Đang chờ đối soát từ sàn";
  }
  return null;
}

export default function AccountModal({
  user,
  initialBalance,
  initialTab = "orders",
  isReferredUser = null,
  onClose,
  onSignOut,
  onNotify,
}: {
  user: User;
  initialBalance?: number;
  initialTab?: "orders" | "referral" | "withdraw";
  isReferredUser?: boolean | null;
  onClose: () => void;
  onSignOut: () => void;
  onNotify: (msg: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<"orders" | "referral" | "withdraw">(initialTab);
  const initialCache = getCachedAccount(user.id);
  const [wallet, setWallet] = useState<WalletData>(() => {
    let savedBank = { bank_name: "", bank_account_no: "", bank_account_name: "" };
    if (typeof window !== "undefined") {
      try {
        const storedBank = localStorage.getItem("dealhoan_bank_info_" + user.id);
        if (storedBank) {
          const parsed = JSON.parse(storedBank);
          savedBank = {
            bank_name: parsed.bank_name || "",
            bank_account_no: parsed.bank_account_no || "",
            bank_account_name: parsed.bank_account_name || "",
          };
        }
      } catch {}
    }
    if (initialCache?.wallet) {
      return {
        ...initialCache.wallet,
        bank_name: initialCache.wallet.bank_name || savedBank.bank_name,
        bank_account_no: initialCache.wallet.bank_account_no || savedBank.bank_account_no,
        bank_account_name: initialCache.wallet.bank_account_name || savedBank.bank_account_name,
      };
    }
    return {
      balance: initialBalance ?? 0,
      pending_balance: 0,
      locked_balance: 0,
      total_withdrawn: 0,
      ...savedBank,
    };
  });
  const [history, setHistory] = useState<WithdrawalItem[]>(() => {
    const cachedHistory = initialCache?.history ?? [];
    let localPending: WithdrawalItem[] = [];
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("dealhoan_pending_withdrawals_" + user.id);
        if (raw) localPending = JSON.parse(raw);
      } catch {}
    }
    if (cachedHistory.length === 0) return localPending;
    const ids = new Set(cachedHistory.map((item) => item.id));
    const merged = [...cachedHistory];
    for (const item of localPending) {
      if (!ids.has(item.id) && item.status === "pending") {
        merged.push(item);
        ids.add(item.id);
      }
    }
    merged.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return merged;
  });
  const [orders, setOrders] = useState<CashbackOrderItem[]>(() => initialCache?.orders ?? []);

  // Form Ngân hàng
  const [bankName, setBankName] = useState(() => {
    if (initialCache?.wallet?.bank_name) return initialCache.wallet.bank_name;
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("dealhoan_bank_info_" + user.id);
        if (stored) return JSON.parse(stored).bank_name || VN_BANKS[0];
      } catch {}
    }
    return VN_BANKS[0];
  });
  const [accountNo, setAccountNo] = useState(() => {
    if (initialCache?.wallet?.bank_account_no) return initialCache.wallet.bank_account_no;
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("dealhoan_bank_info_" + user.id);
        if (stored) return JSON.parse(stored).bank_account_no || "";
      } catch {}
    }
    return "";
  });
  const [accountName, setAccountName] = useState(() => {
    if (initialCache?.wallet?.bank_account_name) return initialCache.wallet.bank_account_name;
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("dealhoan_bank_info_" + user.id);
        if (stored) return JSON.parse(stored).bank_account_name || "";
      } catch {}
    }
    return "";
  });
  const [savingBank, setSavingBank] = useState(false);
  const [bankSavedSuccess, setBankSavedSuccess] = useState(false);

  // Form Rút tiền
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState("");
  const [showVietQr, setShowVietQr] = useState(false);
  const [activeQrItem, setActiveQrItem] = useState<WithdrawalItem | null>(null);
  const [sharePayload, setSharePayload] = useState<ShareCardPayload | null>(null);

  const [editingBank, setEditingBank] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(() => ({
    wallet: !initialCache,
    orders: !initialCache,
    history: !initialCache,
  }));
  const [loadErrors, setLoadErrors] = useState<Record<string, string>>({});
  const [referral, setReferral] = useState<UserReferralSummary | null>(() => initialCache?.referral ?? null);
  const [referralLoading, setReferralLoading] = useState(() => !initialCache?.referral);
  const [manualRefInput, setManualRefInput] = useState("");
  const [claimingRef, setClaimingRef] = useState(false);
  const [claimRefError, setClaimRefError] = useState("");
  const [claimRefSuccess, setClaimRefSuccess] = useState("");
  const [copiedTarget, setCopiedTarget] = useState<"link" | "share" | "code" | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [nowMs] = useState(() => Date.now());
  const openerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const tabId = useId();

  useEffect(() => {
    openerRef.current = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      document.body.style.overflow = oldOverflow;
      openerRef.current?.focus();
    };
  }, []);

  const refCode = formatReferralCode(user.id);

  // Tải dữ liệu ví và lịch sử từ server
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem("dealhoan_shopping_sessions");
      } catch {}
    }
    let cancelled = false;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 12000);

    const applyWalletData = (serverW: WalletData) => {
      if (serverW.bank_account_no) {
        setWallet(serverW);
        setBankName(serverW.bank_name || VN_BANKS[0]);
        setAccountNo(serverW.bank_account_no);
        setAccountName(serverW.bank_account_name || "");
        try {
          localStorage.setItem(
            "dealhoan_bank_info_" + user.id,
            JSON.stringify({
              bank_name: serverW.bank_name || VN_BANKS[0],
              bank_account_no: serverW.bank_account_no,
              bank_account_name: serverW.bank_account_name || "",
            })
          );
        } catch {}
      } else {
        try {
          const stored = localStorage.getItem("dealhoan_bank_info_" + user.id);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed.bank_account_no) {
              setWallet((prev) => ({
                ...prev,
                ...serverW,
                bank_name: parsed.bank_name || VN_BANKS[0],
                bank_account_no: parsed.bank_account_no,
                bank_account_name: parsed.bank_account_name || "",
              }));
              setBankName(parsed.bank_name || VN_BANKS[0]);
              setAccountNo(parsed.bank_account_no);
              setAccountName(parsed.bank_account_name || "");
              fetch("/api/wallet", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(parsed),
              }).catch(() => {});
              return;
            }
          }
        } catch {}
        setWallet(serverW);
      }
    };

    const applyOrdersData = (serverOrders: CashbackOrderItem[]) => {
      if (Array.isArray(serverOrders)) {
        setOrders(serverOrders);
      }
    };

    const applyHistoryData = (serverHistory: WithdrawalItem[]) => {
      let localPending: WithdrawalItem[] = [];
      if (typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem("dealhoan_pending_withdrawals_" + user.id);
          if (raw) localPending = JSON.parse(raw);
        } catch {}
      }

      const existingIds = new Set(serverHistory.map((s) => s.id));
      const merged = [...serverHistory];
      for (const item of localPending) {
        if (!existingIds.has(item.id)) {
          if (item.status === "pending") {
            merged.push(item);
            existingIds.add(item.id);
          }
        }
      }
      merged.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setHistory(merged);
    };

    // 1. Dùng cache tức thì + tái sử dụng 1 request hợp nhất (wallet + orders + history + referral)
    const hasWarmCache = Boolean(getCachedAccount(user.id));
    fetchUserAccount(user.id, { force: refreshKey > 0, maxAgeMs: 10_000 })
      .then((snap) => {
        if (cancelled) return;
        if (!snap) throw new Error("Unified fetch failed");
        applyWalletData(snap.wallet);
        applyOrdersData(snap.orders);
        applyHistoryData(snap.history);
        if (snap.referral) {
          setReferral(snap.referral);
          setReferralLoading(false);
        } else {
          fetch("/api/referral", { cache: "no-store", signal: controller.signal })
            .then((res) => (res.ok ? res.json() : null))
            .then((refData) => {
              if (!cancelled && refData?.success) {
                const summary = refData as UserReferralSummary;
                setReferral(summary);
                patchCachedAccount(user.id, { referral: summary });
              }
            })
            .catch(() => {})
            .finally(() => {
              if (!cancelled) setReferralLoading(false);
            });
        }
        clearTimeout(deadline);
        setLoading({ wallet: false, orders: false, history: false });
      })
      .catch(() => {
        if (cancelled) return;
        if (hasWarmCache) {
          clearTimeout(deadline);
          setLoading({ wallet: false, orders: false, history: false });
          setReferralLoading(false);
          return;
        }
        // Fallback: Tải song song từng endpoint nếu unified endpoint gặp sự cố
        let remaining = 3;
        const finish = (key: "wallet" | "orders" | "history") => {
          if (--remaining === 0) clearTimeout(deadline);
          if (!cancelled) setLoading((prev) => ({ ...prev, [key]: false }));
        };
        const failed = (key: string) => {
          if (!cancelled) setLoadErrors((prev) => ({ ...prev, [key]: "Tải dữ liệu chưa thành công. Vui lòng thử lại." }));
        };

        fetch("/api/wallet", { cache: "no-store", signal: controller.signal })
          .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
          .then((data) => {
            if (!cancelled && data.wallet) applyWalletData(data.wallet);
          })
          .catch(() => failed("wallet"))
          .finally(() => finish("wallet"));

        fetch("/api/wallet/withdraw", { cache: "no-store", signal: controller.signal })
          .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
          .then((data) => {
            if (!cancelled && Array.isArray(data.history)) applyHistoryData(data.history);
          })
          .catch(() => failed("history"))
          .finally(() => finish("history"));

        fetch("/api/wallet/orders", { cache: "no-store", signal: controller.signal })
          .then((res) => { if (!res.ok) throw new Error(); return res.json(); })
          .then((data) => {
            if (!cancelled && Array.isArray(data.orders)) applyOrdersData(data.orders);
          })
          .catch(() => failed("orders"))
          .finally(() => finish("orders"));

        fetch("/api/referral", { cache: "no-store", signal: controller.signal })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (!cancelled && data?.success) setReferral(data as UserReferralSummary);
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setReferralLoading(false);
          });
      });

    return () => {
      cancelled = true;
      clearTimeout(deadline);
      controller.abort();
    };
  }, [user.id, refreshKey]);

  // Kiểm tra tài khoản ngân hàng đã sẵn sàng chưa
  const isBankReady = Boolean(wallet.bank_account_no && wallet.bank_name);

  // Số tiền parsed
  const parsedAmount = Number(withdrawAmount.replace(/\D/g, ""));

  // Hệ thống Validate nhiều Rule chặt chẽ cho số tiền rút
  const validateWithdrawal = (): { isValid: boolean; error?: string; hint?: string } => {
    if (!isBankReady) {
      return { isValid: false, error: "Vui lòng lưu thông tin ngân hàng trước khi rút tiền." };
    }
    if (wallet.balance < 10000) {
      return {
        isValid: false,
        error: `Số dư khả dụng (${formatVnd(wallet.balance)}) chưa đạt mức tối thiểu 10.000đ để rút.`,
      };
    }
    if (!withdrawAmount) {
      return {
        isValid: false,
        hint: `Số dư khả dụng: ${formatVnd(wallet.balance)} · Rút tối thiểu 10.000đ`,
      };
    }
    if (!parsedAmount || parsedAmount <= 0) {
      return { isValid: false, error: "Số tiền muốn rút không hợp lệ." };
    }
    if (parsedAmount < 10000) {
      return {
        isValid: false,
        error: "Số tiền rút tối thiểu là 10.000đ.",
      };
    }
    if (parsedAmount > wallet.balance) {
      return {
        isValid: false,
        error: `Số tiền rút (${formatVnd(parsedAmount)}) vượt quá số dư khả dụng (${formatVnd(wallet.balance)}).`,
      };
    }
    if (parsedAmount > 50000000) {
      return {
        isValid: false,
        error: "Số tiền rút tối đa mỗi lệnh là 50.000.000đ.",
      };
    }
    if (parsedAmount % 1000 !== 0) {
      return {
        isValid: false,
        error: "Số tiền rút phải là bội số của 1.000đ (Ví dụ: 10.000đ, 20.000đ, 50.000đ...).",
      };
    }
    return {
      isValid: true,
      hint: `✓ Hợp lệ · Số dư còn lại sau khi rút: ${formatVnd(wallet.balance - parsedAmount)}`,
    };
  };

  const amountValidation = validateWithdrawal();

  // Xử lý lưu ngân hàng chặt chẽ + lưu cả client và server
  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNo = accountNo.replace(/\D/g, "");
    const cleanName = accountName.trim().toUpperCase();

    if (!bankName) {
      return onNotify("⚠️ Vui lòng chọn ngân hàng!");
    }
    if (!cleanNo || cleanNo.length < 6 || cleanNo.length > 20) {
      return onNotify("⚠️ STK phải từ 6 - 20 số!");
    }
    if (!cleanName || cleanName.length < 3) {
      return onNotify("⚠️ Tên chủ tài khoản từ 3 ký tự!");
    }
    if (/[0-9!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(cleanName)) {
      return onNotify("⚠️ Tên tài khoản không chứa số/ký tự đặc biệt!");
    }

    // 1. Lưu ngay vào localStorage
    try {
      localStorage.setItem(
        "dealhoan_bank_info_" + user.id,
        JSON.stringify({
          bank_name: bankName,
          bank_account_no: cleanNo,
          bank_account_name: cleanName,
        })
      );
    } catch {}

    setAccountNo(cleanNo);
    setAccountName(cleanName);

    try {
      setSavingBank(true);
      const res = await fetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bank_name: bankName,
          bank_account_no: cleanNo,
          bank_account_name: cleanName,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setEditingBank(false);
        setBankSavedSuccess(true);
        setTimeout(() => setBankSavedSuccess(false), 3000);
        onNotify("✅ Đã lưu tài khoản ngân hàng");
        setWallet((prev) => {
          const updatedWallet = {
            ...prev,
            bank_name: bankName,
            bank_account_no: cleanNo,
            bank_account_name: cleanName,
          };
          patchCachedAccount(user.id, { wallet: updatedWallet });
          return updatedWallet;
        });
      } else {
        onNotify("⚠️ " + (data.error || "Không thể lưu thông tin"));
      }
    } catch {
      onNotify("✅ Đã lưu trên thiết bị");
      setWallet((prev) => ({
        ...prev,
        bank_name: bankName,
        bank_account_no: cleanNo,
        bank_account_name: cleanName,
      }));
    } finally {
      setSavingBank(false);
    }
  };

  // Xử lý rút tiền với multi-rule validation
  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError("");

    if (!amountValidation.isValid) {
      setWithdrawError(amountValidation.error || "Số tiền rút không hợp lệ.");
      return;
    }

    try {
      setWithdrawing(true);
      const res = await fetch("/api/wallet/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsedAmount,
          bank_name: wallet.bank_name || bankName,
          bank_account_no: wallet.bank_account_no || accountNo,
          bank_account_name: wallet.bank_account_name || accountName,
        }),
      });
      const data = await res.json();

      if (res.ok) {
        onNotify("🎉 Đã tạo yêu cầu rút tiền!");
        setWithdrawAmount("");
        setWallet((prev) => {
          const nextBalance = typeof data.newBalance === "number" ? data.newBalance : Math.max(0, prev.balance - parsedAmount);
          const nextWithdrawn = prev.total_withdrawn + parsedAmount;
          const nextWallet = {
            ...prev,
            balance: nextBalance,
            total_withdrawn: nextWithdrawn,
          };
          patchCachedAccount(user.id, { wallet: nextWallet });
          return nextWallet;
        });
        if (data.request) {
          setHistory((prev) => {
            const nextHistory = [data.request, ...prev];
            patchCachedAccount(user.id, { history: nextHistory });
            return nextHistory;
          });
          if (typeof window !== "undefined") {
            try {
              const raw = localStorage.getItem("dealhoan_pending_withdrawals_" + user.id);
              const list: WithdrawalItem[] = raw ? JSON.parse(raw) : [];
              const updated = [data.request, ...list.filter((x) => x.id !== data.request.id)];
              localStorage.setItem("dealhoan_pending_withdrawals_" + user.id, JSON.stringify(updated));
            } catch {}
          }
        }
        onNotify(`✓ Đã gửi yêu cầu rút ${formatVnd(parsedAmount)}. Tiền sẽ được chuyển trong 24–48h.`);
      } else {
        setWithdrawError(data.error || "Không thể tạo yêu cầu rút tiền.");
      }
    } catch {
      setWithdrawError("Lỗi kết nối máy chủ. Vui lòng thử lại sau.");
    } finally {
      setWithdrawing(false);
    }
  };

  const setPresetAmount = (val: number) => {
    setWithdrawError("");
    setWithdrawAmount(val.toString());
  };

  const refLink =
    referral?.refLink ||
    buildReferralLink(user.id, typeof window !== "undefined" ? window.location.origin : undefined);

  const markCopied = (target: "link" | "share" | "code") => {
    setCopiedTarget(target);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedTarget(null), 2200);
  };

  const copyRefCode = async () => {
    const ok = await copyTextToClipboard(refCode);
    if (ok) {
      markCopied("code");
      onNotify("Đã sao chép mã giới thiệu: " + refCode);
    }
  };

  const copyRefLink = async () => {
    const ok = await copyTextToClipboard(refLink);
    if (ok) {
      markCopied("link");
      onNotify("Đã sao chép link giới thiệu");
    }
  };

  const shareRefLink = async () => {
    const rewardText = formatVnd(referral?.settings?.refereeReward ?? 20000);
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Nhận hoàn tiền mua sắm cùng DealHoàn",
          text: `Đăng ký DealHoàn qua link của mình để nhận ngay ${rewardText} thưởng chào mừng khi mua sắm hoàn tiền nhé!`,
          url: refLink,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
      }
    }
    const ok = await copyTextToClipboard(refLink);
    if (ok) {
      markCopied("share");
      onNotify("Đã sao chép link giới thiệu");
    }
  };

  const handleClaimManualRef = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaimRefError("");
    setClaimRefSuccess("");
    const code = manualRefInput.trim();
    if (!code) {
      setClaimRefError("Vui lòng nhập mã giới thiệu của bạn bè.");
      return;
    }
    try {
      setClaimingRef(true);
      const { deviceId, fingerprintHash } = await collectDeviceIdentity();
      const res = await fetch("/api/referral/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refCode: code, deviceId, fingerprintHash }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setManualRefInput("");
        const msg = data.message || "Áp dụng mã giới thiệu thành công!";
        setClaimRefSuccess(msg);
        onNotify(msg);
        try {
          window.dispatchEvent(new CustomEvent("dealhoan:referral-updated"));
        } catch {}
        setRefreshKey((k) => k + 1);
      } else {
        setClaimRefError(data.error || "Không thể áp dụng mã giới thiệu.");
      }
    } catch {
      setClaimRefError("Lỗi kết nối máy chủ. Vui lòng thử lại sau.");
    } finally {
      setClaimingRef(false);
    }
  };

  const daysRemaining = (iso: string) => {
    const diff = new Date(iso).getTime() - nowMs;
    if (isNaN(diff) || diff <= 0) return 0;
    return Math.ceil(diff / (24 * 60 * 60 * 1000));
  };

  const referralStatusLabel = (status: string) =>
    status === "unlocked"
      ? "Đã mở khóa"
      : status === "review_pending"
      ? "Chờ duyệt"
      : status === "expired"
      ? "Hết hạn"
      : status === "revoked"
      ? "Đã thu hồi"
      : "Đang khóa";

  const avatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture;
  const displayName = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split("@")[0] || "Tài khoản của bạn";

  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const tabs = [
    { key: "orders", label: "Đơn hoàn tiền", Icon: ShoppingBag },
    { key: "referral", label: "Giới thiệu", Icon: Gift },
    { key: "withdraw", label: "Rút tiền", Icon: CreditCard },
  ] as const;
  const effectiveLockedBalance =
    typeof referral?.lockedBalance === "number"
      ? referral.lockedBalance
      : Number(wallet.locked_balance || 0);
  const showLockedStat = effectiveLockedBalance > 0;
  const knownInvitedUser = referral ? Boolean(referral.incoming) : isReferredUser === true;
  const knownOrganicUser = referral ? !referral.incoming : isReferredUser === false;
  const referralTabBadge = knownInvitedUser
    ? effectiveLockedBalance > 0
      ? {
          text: `+${Math.round(effectiveLockedBalance / 1000)}k`,
          tone: "amber" as const,
        }
      : null
    : knownOrganicUser &&
        (referral?.settings?.enabled ?? true) &&
        (referral?.settings?.referrerCommissionSharePercent ?? 5) > 0
      ? {
          text: `+${referral?.settings?.referrerCommissionSharePercent ?? 5}%`,
          tone: "orange" as const,
        }
      : null;
  const statusLabel = (status: string) =>
    status === "completed"
      ? "Đã hoàn tất"
      : status === "pending"
      ? "Chờ duyệt"
      : status === "tracking"
      ? "Chờ duyệt"
      : "Bị từ chối";
  const busyWallet = loading.wallet || Boolean(loadErrors.wallet);
  const switchTab = (key: typeof activeTab) => { setActiveTab(key); document.getElementById(`${tabId}-${key}`)?.focus(); };
  const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      const menu = dialogRef.current?.querySelector<HTMLDetailsElement>("details[open]");
      if (menu) { menu.open = false; menu.querySelector("summary")?.focus(); return; }
      onClose(); return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), summary, [tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };


  return (
    <div className={s.overlay} onClick={onClose}>
      <div className={s.dialog} ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onDialogKeyDown} onClick={event => event.stopPropagation()}>
        <header className={s.header}>
          <div className={s.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/deal-hoan-mark.png" alt="" width="36" height="36" />
            <span>DealHoàn</span>
          </div>
          <h2 id={titleId}>Ví hoàn tiền</h2>
          <details className={s.profile}>
            <summary><span className={s.avatar}>{avatarUrl ? <Image unoptimized src={avatarUrl} alt="" width={32} height={32} /> : getInitials(displayName)}</span><span className={s.profileLabel}>Tài khoản của bạn</span><CaretDown size={16} /></summary>
            <div className={s.accountMenu}>
              <strong>{displayName}</strong><span className={s.email}>{user.email}</span>
              <button type="button" onClick={copyRefCode}>
                {copiedTarget === "code" ? (
                  <>
                    <CheckCircle size={18} color="#059669" /> Đã sao chép: {refCode}
                  </>
                ) : (
                  <>
                    <Copy size={18} /> Mã mời: {refCode}
                  </>
                )}
              </button>
              <button type="button" onClick={onSignOut}><SignOut size={18} /> Đăng xuất</button>
            </div>
          </details>
          <button type="button" className={s.close} onClick={onClose} aria-label="Đóng ví hoàn tiền"><X size={20} /></button>
        </header>
        <div className={`${s.stats} ${showLockedStat ? s.statsThree : ""}`} aria-label="Tổng quan ví" aria-busy={loading.wallet}>
          <div className={s.stat}>
            <Clock size={27} />
            <div>
              <span>Chờ duyệt</span>
              <strong data-length={formatVnd(wallet.pending_balance).length > 9 ? "long" : formatVnd(wallet.pending_balance).length > 6 ? "medium" : "short"}>
                {busyWallet ? "—" : formatVnd(wallet.pending_balance)}
              </strong>
            </div>
          </div>
          {showLockedStat && (
            <button
              type="button"
              className={`${s.stat} ${s.lockedStat}`}
              onClick={() => switchTab("referral")}
              title="Xem điều kiện mở khóa thưởng giới thiệu"
            >
              <LockKey size={27} />
              <div>
                <span>Đang khóa</span>
                <strong data-length={formatVnd(effectiveLockedBalance).length > 9 ? "long" : formatVnd(effectiveLockedBalance).length > 6 ? "medium" : "short"}>
                  {busyWallet ? "—" : formatVnd(effectiveLockedBalance)}
                </strong>
                <span className={s.lockedHint}>Xem tiến độ mở khóa →</span>
              </div>
            </button>
          )}
          <div className={`${s.stat} ${s.available}`}>
            <Wallet size={27} />
            <div>
              <span>Có thể rút</span>
              <strong data-length={formatVnd(wallet.balance).length > 9 ? "long" : formatVnd(wallet.balance).length > 6 ? "medium" : "short"}>
                {busyWallet ? "—" : formatVnd(wallet.balance)}
              </strong>
            </div>
          </div>
        </div>
        <div className={s.tabs} role="tablist" aria-label="Ví hoàn tiền" onKeyDown={event => {
          const index = tabs.findIndex(tab => tab.key === activeTab);
          const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
          if (next >= 0) { event.preventDefault(); switchTab(tabs[next].key); document.getElementById(`${tabId}-${tabs[next].key}`)?.focus(); }
        }}>
          {tabs.map(({key, label, Icon}) => (
            <button key={key} type="button" role="tab" id={`${tabId}-${key}`} aria-controls={`${tabId}-panel`} aria-selected={activeTab === key} tabIndex={activeTab === key ? 0 : -1} className={activeTab === key ? s.active : ""} onClick={() => switchTab(key)}>
              <Icon size={20} />
              <span>{label}</span>
              {key === "referral" && referralTabBadge && (
                <span className={`${s.tabBadge} ${referralTabBadge.tone === "amber" ? s.tabBadgeAmber : ""}`}>
                  {referralTabBadge.text}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className={s.content} role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${activeTab}`} tabIndex={0}>
          {(loadErrors.wallet || loadErrors[activeTab]) && <div className={s.error} role="alert"><Info size={18} /><span>Tải dữ liệu chưa thành công. Vui lòng thử lại.</span><button type="button" onClick={() => { setLoading({ wallet: true, orders: true, history: true }); setLoadErrors({}); setRefreshKey(key => key + 1); }}>Thử lại</button></div>}
          {activeTab === "orders" && <>
            {loading.orders && orders.length === 0 ? (
              <p className={s.loading} role="status">Đang tải đơn hoàn tiền…</p>
            ) : loadErrors.orders && orders.length === 0 ? null : orders.length === 0 ? (
              <div className={s.empty}>
                <span className={s.emptyIcon}><ShoppingBag size={36} weight="light" /></span>
                <h3>Chưa có đơn hoàn tiền</h3>
              </div>
            ) : (
              <div className={s.list}>
                {orders.map((order) => {
                  const cleanedTitle = cleanProductTitle(order.product_name || "");
                  const userNote = cleanUserNote(order.note, order.status);
                  return (
                    <article className={s.record} key={order.id}>
                      <div className={s.recordBody}>
                        <div className={s.recordLeft}>
                          <h4 className={s.productTitle} title={order.product_name || ""}>
                            {cleanedTitle}
                          </h4>
                          <div className={s.recordMeta}>
                            <span>{order.platform}</span>
                            <span className={s.dot}>·</span>
                            <time>{formatDateShort(order.ordered_at)}</time>
                            <span className={s.dot}>·</span>
                            <span>Đơn {formatVnd(order.order_value)}</span>
                          </div>
                          {userNote && (
                            <div className={s.userNote}>
                              <Clock size={11} weight="bold" />
                              <span>{userNote}</span>
                            </div>
                          )}
                        </div>

                        <div className={s.recordRight}>
                          {order.status !== "rejected" && (
                            <span className={s.cashbackAmount}>
                              +{formatVnd(order.cashback_amount)}
                            </span>
                          )}
                          <span className={s.status} data-status={order.status}>
                            {statusLabel(order.status)}
                          </span>
                          {order.status !== "rejected" && order.cashback_amount > 0 && (
                            <button
                              type="button"
                              className={s.miniShareBtn}
                              onClick={() =>
                                setSharePayload({
                                  kind: "cashback",
                                  platform: order.platform,
                                  productName: cleanedTitle,
                                  orderValue: order.order_value,
                                  cashbackAmount: order.cashback_amount,
                                  cashbackRate:
                                    order.order_value > 0
                                      ? Math.round((order.cashback_amount / order.order_value) * 1000) / 10
                                      : undefined,
                                  isEstimate: false,
                                  dateLabel: formatDateShort(order.ordered_at),
                                })
                              }
                            >
                              <ImageSquare size={12} weight="bold" aria-hidden="true" />
                              <span>Khoe ảnh</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}

                <div className={s.bottomHelp}>
                  <Info size={13} weight="bold" />
                  <span>Đơn mới thường được cập nhật tự động sau 9h sáng mỗi ngày</span>
                </div>
              </div>
            )}
          </>}
          {activeTab === "referral" && (() => {
            if (referralLoading && !referral) {
              return <p className={s.loading} role="status">Đang tải thông tin giới thiệu…</p>;
            }
            if (!referral) {
              return (
                <div className={s.error} role="alert">
                  <Info size={18} />
                  <span>Tải thông tin giới thiệu chưa thành công. Vui lòng thử lại.</span>
                  <button type="button" onClick={() => setRefreshKey((k) => k + 1)}>
                    Thử lại
                  </button>
                </div>
              );
            }

            const incoming = referral.incoming ?? null;
            const isInvitedUser = Boolean(incoming);
            const referrerSharePct = isInvitedUser
              ? 0
              : referral?.settings?.referrerCommissionSharePercent ?? 5;
            const referrerReward = isInvitedUser ? 0 : referral?.settings?.referrerReward ?? 0;
            const refereeReward = referral?.settings?.refereeReward ?? 20000;
            const referrerMin = isInvitedUser ? 0 : referral?.settings?.referrerMinQualifyingCashback ?? 0;
            const refereeMin = referral?.settings?.refereeMinQualifyingCashback ?? 100000;
            const expiryDays = referral?.settings?.expiryDays ?? 90;
            const outgoing = referral?.outgoing ?? [];
            const totalCommPending = referral?.totalCommissionPending ?? 0;
            const totalCommCompleted = referral?.totalCommissionCompleted ?? 0;
            const hasOutgoingActivity = Boolean(
              referral &&
                (referral.totalInvited > 0 ||
                  referral.totalUnlockedBonus > 0 ||
                  totalCommPending > 0 ||
                  totalCommCompleted > 0)
            );
            const isIncomingActive = Boolean(
              incoming && (incoming.status === "locked" || incoming.status === "review_pending")
            );
            const hasActiveOutgoingFixed = outgoing.some(
              (i) =>
                (i.status === "locked" || i.status === "review_pending") &&
                i.rewardAmount > 0 &&
                i.referrerTarget > 0
            );
            const ownCurrent = referral?.ownQualifyingCashback ?? 0;

            const renderLinkBox = () => (
              <div className={s.refLinkBox}>
                <input
                  type="text"
                  readOnly
                  value={refLink}
                  aria-label="Link giới thiệu của bạn"
                  className={s.refLinkInput}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <div className={s.refLinkActions}>
                  <button
                    type="button"
                    className={`${s.refBtnPrimary} ${copiedTarget === "link" ? s.refBtnCopied : ""}`}
                    onClick={copyRefLink}
                  >
                    {copiedTarget === "link" ? (
                      <>
                        <CheckCircle size={15} weight="bold" /> Đã sao chép
                      </>
                    ) : (
                      <>
                        <Copy size={15} weight="bold" /> Sao chép link mời
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className={`${s.refBtnSecondary} ${copiedTarget === "share" ? s.refBtnSecondaryCopied : ""}`}
                    onClick={shareRefLink}
                  >
                    {copiedTarget === "share" ? (
                      <>
                        <CheckCircle size={15} weight="bold" /> Đã sao chép
                      </>
                    ) : (
                      <>
                        <ShareNetwork size={15} weight="bold" /> Chia sẻ
                      </>
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  className={s.refShareCardBtn}
                  onClick={() =>
                    setSharePayload({
                      kind: "invite",
                      totalSaved: Math.max(0, Number(wallet.total_withdrawn || 0) + Number(wallet.balance || 0)),
                      welcomeReward: refereeReward,
                    })
                  }
                >
                  <ImageSquare size={16} weight="bold" aria-hidden="true" />
                  <span>Tạo ảnh mã QR mời bạn (Threads / Story / Zalo)</span>
                </button>
              </div>
            );

            // =================================================================
            // MÀN HÌNH DÀNH RIÊNG CHO USER B (NGƯỜI ĐƯỢC MỜI):
            // Chỉ hiển thị quyền lợi quà chào mừng 20k của B — tuyệt đối không
            // đề cập tỷ lệ % hoa hồng của người giới thiệu.
            // =================================================================
            if (isInvitedUser && incoming) {
              const incomingReward = incoming.rewardAmount;
              const incomingTarget = incoming.refereeTarget > 0 ? incoming.refereeTarget : refereeMin;
              const incomingCurrent = incoming.refereeQualifying;
              const incomingPct =
                incomingTarget > 0
                  ? Math.min(100, Math.round((incomingCurrent / incomingTarget) * 100))
                  : 100;
              const incomingDone = incomingCurrent >= incomingTarget;

              const welcomeTitle =
                incoming.status === "unlocked"
                  ? `Đã mở khóa ${formatVnd(incomingReward)} quà chào mừng`
                  : incoming.status === "review_pending"
                    ? `Quà chào mừng ${formatVnd(incomingReward)} đang chờ duyệt`
                    : incoming.status === "expired"
                      ? `Quà chào mừng ${formatVnd(incomingReward)} đã hết hạn`
                      : incoming.status === "revoked"
                        ? "Quà chào mừng không đủ điều kiện"
                        : `Quà chào mừng ${formatVnd(incomingReward)} của bạn`;

              const welcomeSubtitle =
                incoming.status === "unlocked"
                  ? `Chúc mừng! Khoản thưởng ${formatVnd(incomingReward)} đã được cộng vào số dư Có thể rút của bạn.`
                  : incoming.status === "review_pending"
                    ? `Bạn đã đạt mốc ${formatVnd(incomingTarget)}! Khoản thưởng ${formatVnd(incomingReward)} đang được hệ thống kiểm tra và sẽ mở khóa sớm.`
                    : incoming.status === "expired"
                      ? `Ưu đãi chào mừng ${formatVnd(incomingReward)} đã quá thời hạn ${expiryDays} ngày kể từ khi đăng ký.`
                      : incoming.status === "revoked"
                        ? "Lượt ưu đãi chào mừng này không đáp ứng điều kiện của chương trình."
                        : `Tích lũy đủ ${formatVnd(incomingTarget)} tiền hoàn đã duyệt trong ${expiryDays} ngày kể từ khi đăng ký để tự động mở khóa ${formatVnd(incomingReward)} sang số dư Có thể rút (tính cả số tiền bạn đã rút từ đơn hàng).`;

              return (
                <div>
                  <h3 className={s.sectionTitle}>{welcomeTitle}</h3>
                  <p className={s.refSub}>{welcomeSubtitle}</p>

                  {claimRefSuccess && (
                    <p className={s.refSuccessText} role="status">
                      <CheckCircle size={15} weight="bold" /> {claimRefSuccess}
                    </p>
                  )}

                  <article className={s.refWelcomeCard}>
                    <div className={s.recordBody}>
                      <div className={s.recordLeft}>
                        <h4 className={s.productTitle}>Thưởng thành viên mới</h4>
                        <div className={s.recordMeta}>
                          <span>Được mời bởi {incoming.referrerLabel}</span>
                          <span className={s.dot}>·</span>
                          <span>
                            {incoming.status === "unlocked"
                              ? `Mở khóa ${formatDateShort(incoming.unlockedAt || incoming.createdAt)}`
                              : incoming.status === "locked"
                                ? `Còn ${daysRemaining(incoming.expiresAt)} ngày`
                                : formatDateShort(incoming.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className={s.recordRight}>
                        <span className={s.cashbackAmount}>+{formatVnd(incomingReward)}</span>
                        <span className={s.status} data-status={incoming.status}>
                          {referralStatusLabel(incoming.status)}
                        </span>
                      </div>
                    </div>

                    {isIncomingActive && incomingTarget > 0 && (
                      <div className={s.refWelcomeProgress}>
                        <div className={s.refProgressHead}>
                          <span>Tiến độ mở khóa {formatVnd(incomingReward)}</span>
                          <strong className={incomingDone ? s.refDone : s.refPending}>
                            {incomingDone
                              ? "✓ Đã đạt mốc"
                              : `${formatVnd(incomingCurrent)} / ${formatVnd(incomingTarget)}`}
                          </strong>
                        </div>
                        <div className={s.refProgressBar}>
                          <div
                            className={`${s.refProgressFill} ${incomingDone ? s.refProgressFillDone : ""}`}
                            style={{ width: `${incomingPct}%` }}
                          />
                        </div>
                        {incoming.status === "locked" && (
                          <div className={s.refWelcomeFoot}>
                            <span>
                              Còn thiếu{" "}
                              <strong>{formatVnd(Math.max(0, incomingTarget - incomingCurrent))}</strong> tiền hoàn đã duyệt
                            </span>
                            <span>Hạn {formatDateShort(incoming.expiresAt)}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </article>

                  <div className={s.refDivider} />

                  <h4 className={s.refSecondaryTitle}>
                    Tặng bạn bè {formatVnd(refereeReward)} quà chào mừng
                  </h4>
                  <p className={s.refSub}>
                    Chia sẻ link bên dưới để tặng bạn bè mới {formatVnd(refereeReward)} vào số dư Đang khóa khi đăng ký DealHoàn.
                  </p>
                  {renderLinkBox()}

                  {outgoing.length > 0 && (
                    <>
                      <h4 className={s.refSectionHead}>
                        <span>Bạn bè đã mời ({outgoing.length})</span>
                      </h4>
                      <div className={s.list}>
                        {outgoing.map((item) => {
                          const earnedTotal =
                            (item.earnedCommissionCompleted || 0) + (item.earnedCommissionPending || 0);
                          return (
                            <article className={s.record} key={item.id}>
                              <div className={s.recordBody}>
                                <div className={s.recordLeft}>
                                  <h4 className={s.productTitle}>{item.refereeLabel}</h4>
                                  <div className={s.recordMeta}>
                                    <span>{formatDateShort(item.createdAt)}</span>
                                    <span className={s.dot}>·</span>
                                    <span>
                                      {item.status === "revoked"
                                        ? "Đã thu hồi"
                                        : earnedTotal > 0
                                          ? "Thưởng giới thiệu"
                                          : "Đã tham gia DealHoàn"}
                                    </span>
                                  </div>
                                </div>
                                <div className={s.recordRight}>
                                  {earnedTotal > 0 && (
                                    <span className={s.cashbackAmount}>+{formatVnd(earnedTotal)}</span>
                                  )}
                                  <span
                                    className={s.status}
                                    data-status={
                                      item.status === "revoked"
                                        ? "revoked"
                                        : earnedTotal > 0 && item.earnedCommissionCompleted > 0
                                          ? "unlocked"
                                          : item.earnedCommissionPending > 0
                                            ? "pending"
                                            : "unlocked"
                                    }
                                  >
                                    {item.status === "revoked"
                                      ? "Đã thu hồi"
                                      : item.earnedCommissionPending > 0 && item.earnedCommissionCompleted === 0
                                        ? "Chờ duyệt"
                                        : "Đang hoạt động"}
                                  </span>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              );
            }

            // =================================================================
            // MÀN HÌNH DÀNH RIÊNG CHO USER A (NGƯỜI GIỚI THIỆU / USER THƯỜNG):
            // Hiển thị rõ cơ chế nhận 5% hoa hồng trọn đời + danh sách bạn bè &
            // hoa hồng chờ duyệt / đã nhận của chính User A.
            // =================================================================
            const ownPct =
              referrerMin > 0 ? Math.min(100, Math.round((ownCurrent / referrerMin) * 100)) : 100;
            const ownDone = ownCurrent >= referrerMin;

            const formatFriendCommissionMeta = (item: (typeof outgoing)[number]) => {
              if (item.status === "revoked") return "Đã thu hồi";
              if (item.earnedOrderCount > 0) {
                const parts: string[] = [`${item.earnedOrderCount} đơn`];
                if (item.earnedCommissionCompleted > 0) {
                  parts.push(`${formatVnd(item.earnedCommissionCompleted)} khả dụng`);
                }
                if (item.earnedCommissionPending > 0) {
                  parts.push(`${formatVnd(item.earnedCommissionPending)} chờ duyệt`);
                }
                return parts.join(" · ");
              }
              if (referrerSharePct > 0) return `Nhận ${referrerSharePct}% trọn đời`;
              if (item.status === "unlocked") {
                return `Mở khóa ${formatDateShort(item.unlockedAt || item.createdAt)}`;
              }
              return `Còn ${daysRemaining(item.expiresAt)} ngày`;
            };

            return (
              <div>
                {referral && !referral.settings.enabled && (
                  <div className={s.orderNotice} role="status">
                    <Info size={16} weight="bold" />
                    <span>Chương trình tạm dừng nhận lượt mới. Quyền lợi trước đó vẫn giữ nguyên.</span>
                  </div>
                )}

                <h3 className={s.sectionTitle}>
                  {referrerSharePct > 0
                    ? `Mời bạn bè, nhận ${referrerSharePct}% hoa hồng trọn đời`
                    : `Mời bạn bè, nhận ${formatVnd(referrerReward)}`}
                </h3>
                {referrerSharePct <= 0 && (
                  <p className={s.refSub}>
                    {referrerReward === refereeReward && referrerMin === refereeMin
                      ? `Mỗi người nhận ${formatVnd(referrerReward)} khi cùng đạt ${formatVnd(refereeMin)} tiền hoàn trong ${expiryDays} ngày.`
                      : `Bạn nhận ${formatVnd(referrerReward)}, bạn bè nhận ${formatVnd(refereeReward)} khi đạt mốc hoàn tiền trong ${expiryDays} ngày.`}
                  </p>
                )}

                {referrerSharePct > 0 && (
                  <ol className={s.refSteps} aria-label="Cách nhận hoa hồng giới thiệu">
                    <li>
                      <b>1</b>
                      <span>Gửi link mời cho bạn bè chưa có tài khoản DealHoàn</span>
                    </li>
                    <li>
                      <b>2</b>
                      <span>Bạn bè đăng ký nhận {formatVnd(refereeReward)} & mua sắm hoàn tiền</span>
                    </li>
                    <li>
                      <b>3</b>
                      <span>Bạn tự động nhận {referrerSharePct}% hoa hồng trọn đời vào ví</span>
                    </li>
                  </ol>
                )}

                {renderLinkBox()}

                {claimRefSuccess && (
                  <p className={s.refSuccessText} role="status">
                    <CheckCircle size={15} weight="bold" /> {claimRefSuccess}
                  </p>
                )}

                {referral?.canEnterManualCode && (
                  <form className={s.refManualForm} onSubmit={handleClaimManualRef}>
                    <div className={s.refManualRow}>
                      <input
                        id="manual-ref-code"
                        type="text"
                        aria-label="Nhập mã giới thiệu"
                        value={manualRefInput}
                        onChange={(e) => {
                          setManualRefInput(e.target.value);
                          setClaimRefError("");
                        }}
                        placeholder={`Có mã giới thiệu? Nhập để nhận ${formatVnd(refereeReward)}`}
                        disabled={claimingRef}
                      />
                      <button type="submit" className={s.refBtnSecondary} disabled={claimingRef}>
                        {claimingRef ? "Đang kiểm tra…" : "Áp dụng"}
                      </button>
                    </div>
                    {claimRefError && <span className={s.refErrorText}>{claimRefError}</span>}
                  </form>
                )}

                {hasOutgoingActivity && (
                  <div className={s.refSummaryStrip}>
                    <div>
                      <span>Đã mời</span>
                      <strong>{referral?.totalInvited ?? 0}</strong>
                    </div>
                    <div className={totalCommPending > 0 ? s.amber : ""}>
                      <span>HH chờ duyệt</span>
                      <strong>{formatVnd(totalCommPending)}</strong>
                    </div>
                    <div
                      className={
                        totalCommCompleted + (referral?.totalUnlockedBonus ?? 0) > 0 ? s.green : ""
                      }
                    >
                      <span>{referrerSharePct > 0 ? "HH đã nhận" : "Đã mở khóa"}</span>
                      <strong>
                        {formatVnd(totalCommCompleted + (referral?.totalUnlockedBonus ?? 0))}
                      </strong>
                    </div>
                  </div>
                )}

                {hasActiveOutgoingFixed && referrerMin > 0 && (
                  <div className={s.refProgressCard}>
                    <div className={s.refProgressHead}>
                      <span>Mốc mở khóa thưởng giới thiệu của bạn</span>
                      <strong className={ownDone ? s.refDone : s.refPending}>
                        {ownDone ? "✓ Đã đạt" : `${formatVnd(ownCurrent)} / ${formatVnd(referrerMin)}`}
                      </strong>
                    </div>
                    <div className={s.refProgressBar}>
                      <div
                        className={`${s.refProgressFill} ${ownDone ? s.refProgressFillDone : ""}`}
                        style={{ width: `${ownPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {outgoing.length === 0 ? (
                  <div className={s.empty}>
                    <span className={s.emptyIcon}><Gift size={36} weight="light" /></span>
                    <h3>Chưa có bạn bè nào</h3>
                  </div>
                ) : (
                  <>
                    <h4 className={s.refSectionHead}>
                      <span>Bạn bè đã mời ({outgoing.length})</span>
                    </h4>
                    <div className={s.list}>
                      {outgoing.map((item) => {
                        const isItemActive = item.status === "locked" || item.status === "review_pending";
                        const showLegacyProgress = isItemActive && item.rewardAmount > 0 && item.refereeTarget > 0;
                        const bDone = item.refereeQualifying >= item.refereeTarget;
                        const bPct =
                          item.refereeTarget > 0
                            ? Math.min(100, Math.round((item.refereeQualifying / item.refereeTarget) * 100))
                            : 100;
                        const earnedTotal =
                          (item.earnedCommissionCompleted || 0) + (item.earnedCommissionPending || 0);
                        return (
                          <article className={s.record} key={item.id}>
                            <div className={s.recordBody}>
                              <div className={s.recordLeft}>
                                <h4 className={s.productTitle}>{item.refereeLabel}</h4>
                                <div className={s.recordMeta}>
                                  <span>{formatDateShort(item.createdAt)}</span>
                                  <span className={s.dot}>·</span>
                                  <span>{formatFriendCommissionMeta(item)}</span>
                                </div>
                              </div>
                              <div className={s.recordRight}>
                                <span className={s.cashbackAmount}>
                                  {earnedTotal > 0
                                    ? `+${formatVnd(earnedTotal)}`
                                    : item.rewardAmount > 0
                                      ? `+${formatVnd(item.rewardAmount)}`
                                      : `+${referrerSharePct}%/đơn`}
                                </span>
                                <span
                                  className={s.status}
                                  data-status={
                                    item.status === "revoked"
                                      ? "revoked"
                                      : earnedTotal > 0 && item.earnedCommissionCompleted > 0
                                        ? "unlocked"
                                        : item.earnedCommissionPending > 0
                                          ? "pending"
                                          : referrerSharePct > 0 && item.rewardAmount === 0
                                            ? "unlocked"
                                            : item.status
                                  }
                                >
                                  {item.status === "revoked"
                                    ? "Đã thu hồi"
                                    : referrerSharePct > 0 && item.rewardAmount === 0
                                      ? item.earnedCommissionPending > 0 && item.earnedCommissionCompleted === 0
                                        ? "Chờ duyệt"
                                        : "Đang hoạt động"
                                      : referralStatusLabel(item.status)}
                                </span>
                              </div>
                            </div>
                            {showLegacyProgress && (
                              <div className={s.refItemMeta}>
                                <div className={s.refMiniProgressRow}>
                                  <span>Mốc thưởng bạn bè</span>
                                  <div className={s.refProgressBar}>
                                    <div
                                      className={`${s.refProgressFill} ${bDone ? s.refProgressFillDone : ""}`}
                                      style={{ width: `${bPct}%` }}
                                    />
                                  </div>
                                  <span>
                                    {formatVnd(item.refereeQualifying)} / {formatVnd(item.refereeTarget)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            );
          })()}
          {activeTab === "withdraw" && <>
            <h3 className={s.sectionTitle}>Rút tiền về ngân hàng</h3>
            {loading.wallet ? <p className={s.loading} role="status">Đang tải thông tin ví…</p> : <>
              {isBankReady && !editingBank ? <div className={s.bankSummary}><span className={s.bankIcon}><Bank size={24} /></span><strong>{wallet.bank_name}</strong><span className={s.masked}>•••• {wallet.bank_account_no.slice(-4)}</span><span className={s.saved}><CheckCircle size={18} />{bankSavedSuccess ? "Đã cập nhật" : "Đã lưu"}</span><button type="button" onClick={() => setEditingBank(true)} aria-expanded={false}>Chỉnh sửa</button></div> : <form onSubmit={async event => { await handleSaveBank(event); }} className={s.bankForm}>
                <div className={s.bankFormHeader}>
                  <h4>{isBankReady ? "Chỉnh sửa tài khoản nhận" : "Thêm tài khoản nhận tiền"}</h4>
                  {isBankReady && (
                    <button
                      type="button"
                      className={s.bankCancelBtn}
                      disabled={savingBank}
                      onClick={() => {
                        setBankName(wallet.bank_name);
                        setAccountNo(wallet.bank_account_no);
                        setAccountName(wallet.bank_account_name);
                        setEditingBank(false);
                      }}
                    >
                      ✕ Đóng
                    </button>
                  )}
                </div>
                <div className={s.bankGrid}>
                  <label className={s.bankField}>
                    Ngân hàng
                    <select value={bankName} onChange={event => setBankName(event.target.value)} disabled={savingBank}>
                      {VN_BANKS.map(bank => <option key={bank}>{bank}</option>)}
                    </select>
                  </label>
                  <label className={s.bankField}>
                    Số tài khoản
                    <input
                      required
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Nhập số tài khoản"
                      value={accountNo}
                      onChange={event => setAccountNo(event.target.value.replace(/\D/g, ""))}
                      disabled={savingBank}
                    />
                  </label>
                  <label className={s.bankField}>
                    Tên chủ tài khoản
                    <input
                      required
                      autoComplete="name"
                      placeholder="Tên in hoa không dấu"
                      value={accountName}
                      onChange={event => setAccountName(event.target.value)}
                      disabled={savingBank}
                    />
                  </label>
                  <div className={s.bankActions}>
                    {isBankReady && (
                      <button
                        type="button"
                        className={s.bankSecondaryBtn}
                        disabled={savingBank}
                        onClick={() => {
                          setBankName(wallet.bank_name);
                          setAccountNo(wallet.bank_account_no);
                          setAccountName(wallet.bank_account_name);
                          setEditingBank(false);
                        }}
                      >
                        Hủy
                      </button>
                    )}
                    <button
                      type="submit"
                      className={s.bankPrimaryBtn}
                      disabled={savingBank || Boolean(loadErrors.wallet)}
                    >
                      {savingBank ? "Đang lưu…" : "Lưu tài khoản"}
                    </button>
                  </div>
                </div>
              </form>}
              <form className={s.withdrawForm} onSubmit={handleWithdraw}>
                <div className={s.amountLabel}><label htmlFor={`${tabId}-amount`}>Số tiền muốn rút</label><span>Tối thiểu 10.000đ</span></div>
                <div className={s.amountInput}><input id={`${tabId}-amount`} inputMode="numeric" autoComplete="off" placeholder="Nhập số tiền" value={withdrawAmount ? Number(withdrawAmount).toLocaleString("vi-VN") : ""} disabled={busyWallet || withdrawing} aria-describedby={withdrawError ? `${tabId}-feedback` : undefined} onChange={event => { setWithdrawAmount(event.target.value.replace(/\D/g, "")); setWithdrawError(""); }} /><span>đ</span></div>
                <div className={s.presets}>
                  {[50000, 100000].map(amount => (
                    <button
                      type="button"
                      key={amount}
                      disabled={busyWallet || withdrawing || wallet.balance < amount}
                      onClick={() => setPresetAmount(amount)}
                    >
                      {formatVnd(amount)}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={busyWallet || withdrawing || wallet.balance < 10000}
                    onClick={() => setPresetAmount(Math.floor(Math.min(wallet.balance, 50000000) / 1000) * 1000)}
                  >
                    Tất cả
                  </button>
                </div>
                {(withdrawError || (withdrawAmount && amountValidation.error)) && (
                  <p id={`${tabId}-feedback`} className={`${s.feedback} ${s.feedbackError}`} aria-live="polite">
                    <Info size={17} /><span>{withdrawError || amountValidation.error}</span>
                  </p>
                )}
                {isBankReady && Number(withdrawAmount) >= 10000 && (
                  <div style={{ marginTop: 10, textAlign: "center" }}>
                    <button
                      type="button"
                      onClick={() => setShowVietQr(!showVietQr)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "5px 12px",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#15803d",
                        background: "#f0fdf4",
                        border: "1px solid #bbf7d0",
                        borderRadius: 8,
                        cursor: "pointer",
                      }}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="3" width="7" height="7" rx="1.5"></rect>
                        <rect x="14" y="3" width="7" height="7" rx="1.5"></rect>
                        <rect x="14" y="14" width="7" height="7" rx="1.5"></rect>
                        <rect x="3" y="14" width="7" height="7" rx="1.5"></rect>
                      </svg>
                      <span>{showVietQr ? "Ẩn mã VietQR" : "Tạo mã VietQR kèm số tiền rút"}</span>
                    </button>
                    {showVietQr && (
                      <div style={{ marginTop: 10, padding: 12, background: "#ffffff", borderRadius: 12, border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`https://img.vietqr.io/image/${getVietQrBankCode(wallet.bank_name || bankName)}-${(wallet.bank_account_no || accountNo).replace(/\s+/g, "")}-compact2.png?amount=${Number(withdrawAmount)}&addInfo=DealHoan%20rut%20tien%20${refCode}`}
                          alt="Mã VietQR"
                          style={{ width: 200, height: "auto", margin: "0 auto", display: "block", borderRadius: 6 }}
                        />
                        <div style={{ fontSize: 11, color: "#15803d", fontWeight: 700, marginTop: 6 }}>
                          Mã VietQR kèm số tiền: {formatVnd(Number(withdrawAmount))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <button type="submit" className={s.primary} disabled={busyWallet || withdrawing || !amountValidation.isValid}>{withdrawing ? "Đang gửi yêu cầu…" : "Rút tiền"}</button>

                {history.length > 0 && (
                  <div style={{ marginTop: 22 }}>
                    <div className={s.historyHeadingRow}>
                      <h4 style={{ margin: 0, fontSize: 13, color: "var(--muted)", fontWeight: 600 }}>Lệnh rút gần đây</h4>
                      {wallet.total_withdrawn > 0 && (
                        <button
                          type="button"
                          className={s.miniShareBtn}
                          onClick={() =>
                            setSharePayload({
                              kind: "withdrawal",
                              amount: wallet.total_withdrawn,
                              bankName: wallet.bank_name,
                              status: "completed",
                              isTotalSummary: true,
                            })
                          }
                        >
                          <ImageSquare size={12} weight="bold" aria-hidden="true" />
                          <span>Khoe tổng đã rút</span>
                        </button>
                      )}
                    </div>
                    <div className={s.list}>
                      {history.slice(0, 3).map((item) => (
                        <article className={s.record} key={item.id}>
                          <div className={s.recordTop}>
                            <strong>{formatVnd(item.amount)}</strong>
                            <span className={s.status} data-status={item.status}>
                              {item.status === "completed" ? "Đã chuyển" : item.status === "pending" ? "Chờ xử lý" : "Bị từ chối"}
                            </span>
                          </div>
                          <div className={s.recordMeta}>
                            <span>{item.bank_name} · •••• {item.bank_account_no.slice(-4)}</span>
                            <time>{formatDate(item.created_at)}</time>
                          </div>
                          {item.note && !/napas/i.test(item.note) && <p>{item.note}</p>}
                          {(item.bank_account_no || item.status !== "rejected") && (
                            <div style={{ marginTop: 6 }}>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                                {item.bank_account_no && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveQrItem(activeQrItem?.id === item.id ? null : item)}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      fontSize: 11,
                                      fontWeight: 600,
                                      color: "#15803d",
                                      background: "#f0fdf4",
                                      border: "1px solid #bbf7d0",
                                      padding: "3px 8px",
                                      borderRadius: 4,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                      <rect x="3" y="3" width="7" height="7" rx="1.5"></rect>
                                      <rect x="14" y="3" width="7" height="7" rx="1.5"></rect>
                                      <rect x="14" y="14" width="7" height="7" rx="1.5"></rect>
                                      <rect x="3" y="14" width="7" height="7" rx="1.5"></rect>
                                    </svg>
                                    <span>{activeQrItem?.id === item.id ? "Ẩn mã QR" : "Mã VietQR rút tiền"}</span>
                                  </button>
                                )}
                                {item.status !== "rejected" && (
                                  <button
                                    type="button"
                                    className={s.miniShareBtn}
                                    onClick={() =>
                                      setSharePayload({
                                        kind: "withdrawal",
                                        amount: item.amount,
                                        bankName: item.bank_name,
                                        status: item.status === "completed" ? "completed" : "pending",
                                        dateLabel: formatDate(item.created_at),
                                      })
                                    }
                                  >
                                    <ImageSquare size={12} weight="bold" aria-hidden="true" />
                                    <span>Khoe ảnh rút tiền</span>
                                  </button>
                                )}
                              </div>
                              {activeQrItem?.id === item.id && (
                                <div style={{ marginTop: 8, textAlign: "center", padding: 8, background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={`https://img.vietqr.io/image/${getVietQrBankCode(item.bank_name)}-${item.bank_account_no.replace(/\s+/g, "")}-compact2.png?amount=${item.amount}&addInfo=DealHoan%20rut%20tien%20${refCode}`}
                                    alt="Mã VietQR"
                                    style={{ width: 180, height: "auto", margin: "0 auto", display: "block", borderRadius: 6 }}
                                  />
                                  <div style={{ fontSize: 11, color: "#15803d", fontWeight: 700, marginTop: 4 }}>
                                    Số tiền: {formatVnd(item.amount)}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            </>}
          </>}
        </div>
        <footer className={s.footer}>
          <Link href="/#contact" onClick={onClose}><Question size={19} /> Cần hỗ trợ?</Link>
          <div className={s.footerContacts}>
            <a href={SITE_CONTACT.hotlineHref} className={s.footerContactBtn}>
              <PhoneCall size={15} weight="fill" aria-hidden="true" />
              <span>{SITE_CONTACT.hotlineDisplay}</span>
            </a>
            <a
              href={SITE_CONTACT.facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={s.footerContactBtn}
            >
              <FacebookLogo size={16} weight="fill" aria-hidden="true" />
              <span>Facebook</span>
            </a>
          </div>
        </footer>
      </div>
      {sharePayload && (
        <ShareCardModal
          payload={sharePayload}
          userCtx={{
            userId: user.id,
            isReferredUser: knownInvitedUser,
            welcomeReward: referral?.settings?.refereeReward ?? 20000,
            referrerSharePercent: referral?.settings?.referrerCommissionSharePercent ?? 5,
          }}
          onClose={() => setSharePayload(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
