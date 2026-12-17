"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  ArrowClockwise,
  ArrowSquareOut,
  CaretDown,
  CaretRight,
  CheckCircle,
  Clock,
  CloudArrowUp,
  Copy,
  Desktop,
  DeviceMobile,
  DownloadSimple,
  Info,
  MagnifyingGlass,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import type { DiagnosedTrackingEvent, DiagnosticSeverity } from "@/lib/deals/click-tracking";
import { escapeCsvCell } from "@/lib/referral/csv";
import design from "./admin-users.module.css";

interface TrackingSummary {
  totalEvents: number;
  totalClicks: number;
  shopeeFoodClicks: number;
  matchedCount: number;
  pendingWindowCount: number;
  unmatchedClicksCount: number;
  inAppRiskCount: number;
  resolveOnlyCount: number;
}

function formatDateTimeFull(iso?: string | null) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatShortTimeParts(iso?: string | null): { hm: string; dm: string } {
  if (!iso) return { hm: "—", dm: "" };
  try {
    const d = new Date(iso);
    const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
    const dm = d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
    return { hm, dm };
  } catch {
    return { hm: iso, dm: "" };
  }
}

function formatVnd(amount: number) {
  return `${Math.round(amount || 0).toLocaleString("vi-VN")}đ`;
}

function formatCompactBrowser(ev: DiagnosedTrackingEvent): string {
  const os =
    ev.deviceType === "ios"
      ? "iOS"
      : ev.deviceType === "android"
        ? "Android"
        : ev.deviceType === "desktop"
          ? "PC"
          : "";
  if (ev.isInAppBrowser) {
    const app = ev.inAppName || "WebView";
    return os ? `${app} · ${os}` : app;
  }
  switch (ev.browserEnv) {
    case "ios_safari":
      return "Safari · iOS";
    case "ios_chrome":
      return "Chrome · iOS";
    case "android_chrome":
      return "Chrome · Android";
    case "android_samsung":
      return "Samsung · Android";
    case "desktop":
      return ev.browserLabel.includes("macOS")
        ? "macOS"
        : ev.browserLabel.includes("Windows")
          ? "Windows"
          : "Máy tính";
    default:
      return ev.browserLabel;
  }
}

function getActionMeta(ev: DiagnosedTrackingEvent): { label: string; className: string } {
  if (ev.eventKind === "error" || ev.actionType === "resolve_failed") {
    return {
      label: "Lỗi link",
      className: "bg-red-50 text-red-700 border-red-200/80",
    };
  }
  if (ev.actionType === "copy_link") {
    return {
      label: "Copy link",
      className: "bg-violet-50 text-violet-700 border-violet-200/80",
    };
  }
  if (ev.eventKind === "click") {
    return {
      label: ev.platformFamily === "ShopeeFood" ? "Đặt món" : "Bấm mua",
      className: "bg-orange-50 text-orange-700 border-orange-200/80",
    };
  }
  return {
    label: "Dán link",
    className: "bg-stone-100 text-stone-500 border-stone-200/70",
  };
}

function getPlatformBadgeClass(family: DiagnosedTrackingEvent["platformFamily"]): string {
  switch (family) {
    case "Shopee":
      return "bg-orange-50 text-orange-700 border-orange-200/70";
    case "ShopeeFood":
      return "bg-rose-50 text-rose-700 border-rose-200/70";
    case "Lazada":
      return "bg-indigo-50 text-indigo-700 border-indigo-200/70";
    case "TikTok Shop":
      return "bg-zinc-100 text-zinc-800 border-zinc-200";
    default:
      return "bg-stone-100 text-stone-700 border-stone-200";
  }
}

function getCompactStatusHint(ev: DiagnosedTrackingEvent): {
  text: string;
  tone: "ok" | "warn" | "error" | "muted";
} | null {
  if (ev.matchedOrder) {
    const idShort =
      ev.matchedOrder.orderId.length > 14
        ? `#${ev.matchedOrder.orderId.slice(-10)}`
        : `#${ev.matchedOrder.orderId}`;
    if (ev.matchedOrder.status === "rejected") {
      return { text: `${idShort} · Bị hủy`, tone: "warn" };
    }
    return {
      text: `${idShort} · +${formatVnd(ev.matchedOrder.cashbackAmount)}`,
      tone: "ok",
    };
  }

  if (ev.matchStatus === "failed") {
    return { text: ev.errorMessage || "Không giải mã được link", tone: "error" };
  }

  const codes = new Set(ev.diagnostics.map((d) => d.code));
  if (codes.has("anonymous_sub_id")) {
    return { text: "Khách chưa đăng nhập", tone: "warn" };
  }
  if (codes.has("food_no_contract_flag")) {
    return { text: "Quán chưa rõ HĐ Aff", tone: "warn" };
  }
  if (codes.has("food_desktop")) {
    return { text: "Đặt Food trên PC", tone: "warn" };
  }
  if (codes.has("in_app_browser")) {
    return { text: `Rủi ro mất tracking (${ev.inAppName || "WebView"})`, tone: "error" };
  }
  if (ev.matchStatus === "unmatched") {
    return { text: "Quá hạn đối soát", tone: "warn" };
  }
  return null;
}

const SEVERITY_BADGE: Record<DiagnosticSeverity, string> = {
  ok: "bg-emerald-50 text-emerald-800 border-emerald-200",
  info: "bg-sky-50 text-sky-800 border-sky-200",
  warn: "bg-amber-50 text-amber-800 border-amber-200",
  error: "bg-red-50 text-red-700 border-red-200",
};

const MATCH_STATUS_META: Record<
  DiagnosedTrackingEvent["matchStatus"],
  { label: string; dot: string; className: string }
> = {
  matched: {
    label: "Đã khớp đơn",
    dot: "bg-emerald-500",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  pending_window: {
    label: "Chờ sàn (T+1)",
    dot: "bg-sky-500",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  unmatched: {
    label: "Chưa thấy đơn",
    dot: "bg-amber-500",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  resolve_only: {
    label: "Chỉ dán link",
    dot: "bg-stone-400",
    className: "bg-stone-100 text-stone-600 border-stone-200",
  },
  failed: {
    label: "Lỗi link",
    dot: "bg-red-500",
    className: "bg-red-50 text-red-700 border-red-200",
  },
};

export function AdminTrackingTab({
  getHeaders,
  onToast,
  headerSlot,
}: {
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
  headerSlot?: React.ReactNode;
}) {
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<DiagnosedTrackingEvent[]>([]);
  const [summary, setSummary] = useState<TrackingSummary>({
    totalEvents: 0,
    totalClicks: 0,
    shopeeFoodClicks: 0,
    matchedCount: 0,
    pendingWindowCount: 0,
    unmatchedClicksCount: 0,
    inAppRiskCount: 0,
    resolveOnlyCount: 0,
  });

  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState("all");
  const [eventKind, setEventKind] = useState("all");
  const [matchStatus, setMatchStatus] = useState("all");
  const [days, setDays] = useState("14");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [showFoodSync, setShowFoodSync] = useState(false);
  const [foodJsonText, setFoodJsonText] = useState("");
  const [syncingFoodJson, setSyncingFoodJson] = useState(false);
  const [foodSyncFeedback, setFoodSyncFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const openShopeeFoodReportTab = () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const startSec = nowSec - 30 * 86400;
    const url = `https://affiliate.shopee.vn/api/v3/report/list?version=1&tenant=2&purchase_time_s=${startSec}&purchase_time_e=${nowSec}&page_num=1&page=1&page_size=100`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleSyncFoodJson = async () => {
    const trimmed = foodJsonText.trim();
    if (!trimmed) {
      setFoodSyncFeedback({ ok: false, text: "Hãy dán nội dung JSON từ link báo cáo ShopeeFood (tenant=2)." });
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      setFoodSyncFeedback({ ok: false, text: "Nội dung dán chưa phải JSON hợp lệ (hãy Ctrl+A → Ctrl+C toàn bộ trang báo cáo)." });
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
      setFoodSyncFeedback({
        ok: true,
        text: "Shopee trả về 0 đơn ShopeeFood (list rỗng) trong 30 ngày qua → xác nhận đơn chưa được ghi nhận ở phía Shopee.",
      });
      return;
    }

    setSyncingFoodJson(true);
    setFoodSyncFeedback(null);
    try {
      const res = await fetch("/api/admin/shopee/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getHeadersRef.current(),
        },
        body: JSON.stringify({ shopeeFoodReport: parsed }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const msg = String(data.message || `Đã nạp ${data.importedCount ?? 0} đơn ShopeeFood.`);
        setFoodSyncFeedback({ ok: true, text: msg });
        onToastRef.current(`✓ ${msg}`);
        setFoodJsonText("");
        void loadTracking();
      } else {
        const errText = String(data.error || "Không thể nạp JSON ShopeeFood.");
        setFoodSyncFeedback({ ok: false, text: errText });
        onToastRef.current(`⚠️ ${errText}`);
      }
    } catch {
      setFoodSyncFeedback({ ok: false, text: "Lỗi kết nối máy chủ khi nạp JSON ShopeeFood." });
    } finally {
      setSyncingFoodJson(false);
    }
  };

  const getHeadersRef = useRef(getHeaders);
  const onToastRef = useRef(onToast);
  useEffect(() => {
    getHeadersRef.current = getHeaders;
    onToastRef.current = onToast;
  });

  const loadTracking = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (platform !== "all") qs.set("platform", platform);
      if (eventKind !== "all") qs.set("eventKind", eventKind);
      if (matchStatus !== "all") qs.set("matchStatus", matchStatus);
      if (query.trim()) qs.set("q", query.trim());
      qs.set("days", days);
      qs.set("limit", "150");

      const res = await fetch(`/api/admin/tracking?${qs.toString()}`, {
        headers: getHeadersRef.current(),
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setEvents(Array.isArray(data.events) ? data.events : []);
        if (data.summary) setSummary(data.summary);
      } else {
        onToastRef.current(`⚠️ ${data.error || "Không thể tải dữ liệu tracking click."}`);
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối khi tải dữ liệu tracking click.");
    } finally {
      setLoading(false);
    }
  }, [platform, eventKind, matchStatus, query, days]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTracking();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadTracking]);

  const exportCsv = () => {
    const header = [
      "Thời gian",
      "Hành động",
      "Sàn",
      "Email khách",
      "Sub ID",
      "Quán / Sản phẩm",
      "Mã quán (restaurantId)",
      "Hợp đồng Aff (has_contract)",
      "Trình duyệt / Thiết bị",
      "Zalo/FB WebView",
      "Trạng thái khớp đơn",
      "Mã đơn khớp",
      "Chẩn đoán nguyên nhân",
      "Link gốc",
      "Link hoàn tiền",
    ];
    const rows = [
      header.join(","),
      ...events.map((e) =>
        [
          formatDateTimeFull(e.createdAt),
          e.actionLabel,
          e.platform,
          e.userEmail || e.userId || "guest",
          e.subId || "",
          e.productName,
          e.restaurantId || "",
          e.hasContract === null ? "" : e.hasContract ? "true" : "false",
          e.browserLabel,
          e.isInAppBrowser ? e.inAppName || "yes" : "no",
          MATCH_STATUS_META[e.matchStatus]?.label || e.matchStatus,
          e.matchedOrder?.orderId || "",
          e.primaryVerdict,
          e.rawUrl || "",
          e.trackedLink || "",
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dealhoan-click-tracking-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`✓ Đã xuất ${events.length} dòng Tracking Click ra CSV!`);
  };

  const copyText = (text: string, label: string) => {
    if (!text) return;
    navigator.clipboard
      ?.writeText(text)
      .then(() => onToast(`✓ Đã sao chép ${label}`))
      .catch(() => onToast("⚠️ Không thể sao chép."));
  };

  const hasActiveFilters = Boolean(
    query.trim() || platform !== "all" || eventKind !== "all" || matchStatus !== "all" || days !== "14"
  );

  const matchRate =
    summary.totalClicks > 0
      ? Math.min(100, Math.round((summary.matchedCount / summary.totalClicks) * 100))
      : null;

  return (
    <section className="flex flex-col gap-3.5">
      <div className={design.titleBar} style={{ marginBottom: 0 }}>
        <div className="flex items-center gap-3 flex-wrap">
          <h1>{headerSlot ? "Sổ cái & Tracking" : "Tracking Click & Chẩn đoán đơn"}</h1>
          {headerSlot}
        </div>
        <div className="admin-actions-area">
          <button
            type="button"
            className={`admin-btn-secondary ${showFoodSync ? "bg-rose-50 border-rose-300 text-rose-700" : ""}`}
            onClick={() => setShowFoodSync((prev) => !prev)}
            title="Đồng bộ đơn ShopeeFood (tenant=2) — CSV Shopee thường không chứa đơn ShopeeFood"
          >
            <CloudArrowUp size={16} />
            <span>Nạp ShopeeFood</span>
          </button>
          <button
            type="button"
            className={`admin-btn-secondary ${showGuide ? "bg-stone-100 border-stone-400" : ""}`}
            onClick={() => setShowGuide((prev) => !prev)}
            title="Xem ghi chú cơ chế đối soát"
          >
            <Info size={16} />
            <span>Ghi chú</span>
          </button>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadTracking()}
            disabled={loading}
          >
            <ArrowClockwise size={16} className={loading ? "animate-spin" : ""} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            className="admin-btn-primary"
            onClick={exportCsv}
            disabled={events.length === 0}
          >
            <DownloadSimple size={16} />
            <span>Xuất CSV</span>
          </button>
        </div>
      </div>

      {/* ĐỒNG BỘ NHANH SHOPEEFOOD TENANT=2 (VÌ CSV SHOPEE KHÔNG CÓ ĐƠN SHOPEEFOOD) */}
      {showFoodSync && (
        <div className="bg-white border border-rose-200 rounded-xl p-3.5 flex flex-col gap-2.5 shadow-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-stone-900">
                Kiểm tra &amp; Đồng bộ đơn ShopeeFood (API <code>tenant=2</code>)
              </div>
              <p className="text-[11px] text-stone-500 mt-0.5 leading-relaxed">
                File CSV xuất từ <code>affiliate.shopee.vn</code> <strong>chỉ chứa đơn Shopee thường (<code>tenant=0</code>)</strong>, không có đơn ShopeeFood. Bấm nút bên dưới trên trình duyệt đã đăng nhập Shopee Affiliate → copy toàn bộ JSON rồi dán vào ô dưới để nạp &amp; khớp đơn ngay.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFoodSync(false)}
              className="p-1 text-stone-400 hover:text-stone-700 cursor-pointer shrink-0"
              aria-label="Đóng khung nạp ShopeeFood"
            >
              <X size={14} />
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={openShopeeFoodReportTab}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold cursor-pointer"
            >
              <ArrowSquareOut size={14} />
              <span>1. Mở báo cáo JSON ShopeeFood (30 ngày)</span>
            </button>
            <span className="text-[11px] text-stone-400">
              Nếu JSON hiện <code>&quot;list&quot;:[]</code> tức là Shopee chưa ghi nhận đơn nào.
            </span>
          </div>
          <textarea
            rows={3}
            value={foodJsonText}
            onChange={(e) => setFoodJsonText(e.target.value)}
            placeholder='2. Dán toàn bộ JSON từ affiliate.shopee.vn/api/v3/report/list?version=1&tenant=2... vào đây (ví dụ {"code":0,"data":{"list":[...]}})'
            className="w-full rounded-lg border border-stone-200 px-3 py-2 text-[11px] font-mono text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-rose-400"
          />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void handleSyncFoodJson()}
              disabled={syncingFoodJson || !foodJsonText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <CloudArrowUp size={15} />
              <span>{syncingFoodJson ? "Đang đồng bộ..." : "3. Đồng bộ đơn ShopeeFood"}</span>
            </button>
            {foodSyncFeedback && (
              <span
                className={`text-xs font-medium ${
                  foodSyncFeedback.ok ? "text-emerald-700" : "text-red-600"
                }`}
              >
                {foodSyncFeedback.text}
              </span>
            )}
          </div>
        </div>
      )}

      {/* GHI CHÚ THU GỌN (CHỈ MỞ KHI BẤM) */}
      {showGuide && (
        <div className="flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-xs text-amber-950 leading-relaxed">
          <div className="flex items-start gap-2">
            <Info size={15} className="shrink-0 mt-0.5 text-amber-700" weight="fill" />
            <div>
              Hệ thống tự đối chiếu lượt bấm/dán link với đơn đồng bộ trong <strong>72h</strong> (ShopeeFood thường trả báo cáo sau 24–48h). Khách mở trong{" "}
              <strong>Zalo/FB WebView</strong> dễ bị chặn mở app sàn và mất cookie tracking. Bấm vào từng dòng để xem đầy đủ Sub ID, link và chẩn đoán chi tiết.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="p-0.5 text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
            aria-label="Đóng ghi chú"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* 4 KPI LỌC NHANH */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setEventKind((prev) => (prev === "click" ? "all" : "click"));
            setMatchStatus("all");
          }}
          className={`text-left rounded-xl px-4 py-3 border transition-all cursor-pointer ${
            eventKind === "click" && matchStatus === "all"
              ? "bg-stone-50 border-stone-400 ring-1 ring-stone-300"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Lượt bấm mua</span>
            {summary.shopeeFoodClicks > 0 && (
              <span className="text-[11px] font-medium text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                Food: {summary.shopeeFoodClicks}
              </span>
            )}
          </div>
          <div className="text-2xl font-bold text-stone-900 mt-1 tabular-nums">{summary.totalClicks}</div>
        </button>

        <button
          type="button"
          onClick={() => setMatchStatus((prev) => (prev === "matched" ? "all" : "matched"))}
          className={`text-left rounded-xl px-4 py-3 border transition-all cursor-pointer ${
            matchStatus === "matched"
              ? "bg-emerald-50/70 border-emerald-400 ring-1 ring-emerald-200"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Đã khớp đơn</span>
            <CheckCircle size={15} className="text-emerald-600" weight="fill" />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-emerald-700 tabular-nums">{summary.matchedCount}</span>
            {matchRate !== null && (
              <span className="text-xs font-semibold text-emerald-600/90 tabular-nums">{matchRate}%</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMatchStatus((prev) => (prev === "unmatched" ? "all" : "unmatched"))}
          className={`text-left rounded-xl px-4 py-3 border transition-all cursor-pointer ${
            matchStatus === "unmatched"
              ? "bg-amber-50/70 border-amber-400 ring-1 ring-amber-200"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Chưa thấy đơn</span>
            <Clock size={15} className="text-amber-600" />
          </div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summary.unmatchedClicksCount > 0 ? "text-amber-700" : "text-stone-900"
            }`}
          >
            {summary.unmatchedClicksCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMatchStatus((prev) => (prev === "in_app_risk" ? "all" : "in_app_risk"))}
          className={`text-left rounded-xl px-4 py-3 border transition-all cursor-pointer ${
            matchStatus === "in_app_risk"
              ? "bg-red-50/70 border-red-400 ring-1 ring-red-200"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Mở trong Zalo / FB</span>
            <WarningCircle size={15} className="text-red-500" weight="fill" />
          </div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summary.inAppRiskCount > 0 ? "text-red-600" : "text-stone-900"
            }`}
          >
            {summary.inAppRiskCount}
          </div>
        </button>
      </div>

      {/* THANH LỌC GỌN */}
      <div className="bg-white border border-stone-200 rounded-xl p-2.5 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <MagnifyingGlass
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm email, sản phẩm, mã quán..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-stone-200 text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-stone-400"
          />
        </div>

        {/* Lọc nhanh loại hành động */}
        <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 border border-stone-200/80 h-9">
          {[
            { value: "all", label: "Tất cả" },
            { value: "click", label: "Bấm mua" },
            { value: "resolve", label: "Dán link" },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setEventKind(opt.value)}
              className={`px-2.5 h-full rounded-md text-xs font-medium transition-colors cursor-pointer ${
                eventKind === opt.value
                  ? "bg-white text-stone-900 shadow-xs font-semibold"
                  : "text-stone-500 hover:text-stone-800"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Tất cả sàn</option>
          <option value="Shopee">Shopee</option>
          <option value="ShopeeFood">ShopeeFood</option>
          <option value="Lazada">Lazada</option>
          <option value="TikTok Shop">TikTok Shop</option>
        </select>

        <select
          value={matchStatus}
          onChange={(e) => setMatchStatus(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Mọi trạng thái</option>
          <option value="matched">Đã khớp đơn</option>
          <option value="pending_window">Chờ sàn (T+1)</option>
          <option value="unmatched">Chưa thấy đơn</option>
          <option value="resolve_only">Chỉ dán link</option>
          <option value="in_app_risk">Zalo / FB WebView</option>
          <option value="failed">Lỗi link</option>
        </select>

        <select
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="3">3 ngày</option>
          <option value="7">7 ngày</option>
          <option value="14">14 ngày</option>
          <option value="30">30 ngày</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setPlatform("all");
              setEventKind("all");
              setMatchStatus("all");
              setDays("14");
            }}
            className="h-9 px-2.5 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-xs font-medium text-stone-600 cursor-pointer"
          >
            Đặt lại
          </button>
        )}
      </div>

      {/* BẢNG TRACKING GỌN & TRỰC QUAN */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-stone-50/80 border-b border-stone-200 text-stone-500">
              <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Thời gian</th>
              <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Khách hàng</th>
              <th className="py-2.5 px-4 font-semibold">Sản phẩm / Quán</th>
              <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Thiết bị</th>
              <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Trạng thái</th>
              <th className="py-2.5 px-3 font-semibold w-9" aria-label="Chi tiết" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-stone-400">
                  Đang tải dữ liệu…
                </td>
              </tr>
            ) : events.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-stone-400">
                  Không có lượt nào khớp bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              events.map((ev) => {
                const isExpanded = expandedId === ev.id;
                const { hm, dm } = formatShortTimeParts(ev.createdAt);
                const fullTime = formatDateTimeFull(ev.createdAt);
                const statusMeta = MATCH_STATUS_META[ev.matchStatus] || MATCH_STATUS_META.pending_window;
                const actionMeta = getActionMeta(ev);
                const compactHint = getCompactStatusHint(ev);
                const browserShort = formatCompactBrowser(ev);
                const isResolveRow = ev.eventKind === "resolve";

                return (
                  <React.Fragment key={ev.id}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : ev.id)}
                      className={`border-b border-stone-100 last:border-b-0 cursor-pointer transition-colors ${
                        isExpanded
                          ? "bg-stone-50"
                          : isResolveRow
                            ? "bg-white hover:bg-stone-50/80 opacity-80 hover:opacity-100"
                            : "bg-white hover:bg-stone-50/80"
                      }`}
                    >
                      {/* THỜI GIAN + HÀNH ĐỘNG */}
                      <td className="py-3 px-4 align-middle whitespace-nowrap" title={fullTime}>
                        <div className="flex items-baseline gap-1.5 tabular-nums">
                          <span className="font-semibold text-stone-900">{hm}</span>
                          {dm && <span className="text-[11px] text-stone-400">{dm}</span>}
                        </div>
                        <span
                          className={`inline-flex items-center mt-1 px-1.5 py-0.5 rounded border text-[10.5px] font-semibold ${actionMeta.className}`}
                        >
                          {actionMeta.label}
                        </span>
                      </td>

                      {/* KHÁCH HÀNG */}
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <div
                          className="font-medium text-stone-800 max-w-[185px] truncate"
                          title={ev.userEmail || ev.userName || ev.userId || "Khách chưa đăng nhập"}
                        >
                          {ev.userName ||
                            ev.userEmail ||
                            (ev.userId ? `${ev.userId.slice(0, 8)}…` : "Khách (Guest)")}
                        </div>
                        {ev.userName && ev.userEmail && (
                          <div
                            className="text-[11px] text-stone-400 max-w-[185px] truncate mt-0.5"
                            title={ev.userEmail}
                          >
                            {ev.userEmail}
                          </div>
                        )}
                      </td>

                      {/* SẢN PHẨM / QUÁN */}
                      <td className="py-3 px-4 align-middle max-w-[340px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded border font-semibold text-[10.5px] shrink-0 ${getPlatformBadgeClass(ev.platformFamily)}`}
                          >
                            {ev.platform}
                          </span>
                          <span className="font-medium text-stone-900 truncate" title={ev.productName}>
                            {ev.productName}
                          </span>
                        </div>
                        {(ev.orderValue > 0 || ev.cashbackAmount > 0 || ev.hasContract === false) && (
                          <div className="flex items-center gap-2 mt-1 text-[11px] text-stone-500 tabular-nums">
                            {ev.orderValue > 0 && <span>{formatVnd(ev.orderValue)}</span>}
                            {ev.cashbackAmount > 0 && (
                              <span className="text-emerald-700 font-medium">
                                Hoàn ~{formatVnd(ev.cashbackAmount)}
                              </span>
                            )}
                            {ev.hasContract === false && (
                              <span className="text-amber-700 font-medium">· Chưa rõ HĐ Aff</span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* THIẾT BỊ / TRÌNH DUYỆT */}
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <span
                          title={ev.browserLabel}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium ${
                            ev.isInAppBrowser
                              ? "bg-red-50/80 text-red-700 border-red-200/80"
                              : "bg-stone-50 text-stone-600 border-stone-200/80"
                          }`}
                        >
                          {ev.deviceType === "desktop" ? (
                            <Desktop size={12} />
                          ) : (
                            <DeviceMobile size={12} />
                          )}
                          <span>{browserShort}</span>
                        </span>
                      </td>

                      {/* TRẠNG THÁI (NGẮN GỌN) */}
                      <td className="py-3 px-4 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusMeta.className}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                          {statusMeta.label}
                        </span>
                        {compactHint && (
                          <div
                            title={compactHint.text}
                            className={`text-[11px] mt-1 max-w-[210px] truncate ${
                              compactHint.tone === "ok"
                                ? "text-emerald-700 font-medium"
                                : compactHint.tone === "error"
                                  ? "text-red-600"
                                  : compactHint.tone === "warn"
                                    ? "text-amber-700"
                                    : "text-stone-500"
                            }`}
                          >
                            {compactHint.text}
                          </div>
                        )}
                      </td>

                      {/* CHEVRON */}
                      <td className="py-3 px-3 align-middle text-right text-stone-400">
                        {isExpanded ? <CaretDown size={14} /> : <CaretRight size={14} />}
                      </td>
                    </tr>

                    {/* CHI TIẾT KHI BẤM MỞ RỘNG */}
                    {isExpanded && (
                      <tr className="bg-stone-50/90 border-b border-stone-200">
                        <td colSpan={6} className="px-4 py-3.5">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                            <div className="bg-white border border-stone-200 rounded-lg p-3.5 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-stone-800">Thông tin kỹ thuật</span>
                                <span className="text-[11px] text-stone-400 tabular-nums">{fullTime}</span>
                              </div>
                              <div className="space-y-1.5 text-[11px] text-stone-600">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-stone-500">Hành động</span>
                                  <span className="font-medium text-stone-800">{ev.actionLabel}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-stone-500">Trình duyệt</span>
                                  <span className="font-medium text-stone-800">{ev.browserLabel}</span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-stone-500 shrink-0">Sub ID</span>
                                  <div className="flex items-center gap-1 min-w-0">
                                    <code className="text-stone-800 truncate">{ev.subId || "—"}</code>
                                    {ev.subId && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          copyText(ev.subId || "", "Sub ID");
                                        }}
                                        className="p-0.5 text-stone-400 hover:text-stone-700 cursor-pointer shrink-0"
                                        title="Sao chép Sub ID"
                                      >
                                        <Copy size={12} />
                                      </button>
                                    )}
                                  </div>
                                </div>
                                {ev.restaurantId && (
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-stone-500">Mã quán</span>
                                    <span className="font-mono text-stone-800">
                                      #{ev.restaurantId}
                                      {ev.brandId ? ` · Brand #${ev.brandId}` : ""}
                                      {ev.hasContract !== null
                                        ? ev.hasContract
                                          ? " · Có HĐ Aff"
                                          : " · Chưa có HĐ Aff"
                                        : ""}
                                    </span>
                                  </div>
                                )}
                                {ev.rawUrl && (
                                  <div className="pt-1 border-t border-stone-100 flex items-center justify-between gap-3">
                                    <span className="text-stone-500 shrink-0">Link khách dán</span>
                                    <a
                                      href={ev.rawUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-sky-700 hover:underline inline-flex items-center gap-1 min-w-0"
                                      title={ev.rawUrl}
                                    >
                                      <span className="truncate max-w-[260px]">{ev.rawUrl}</span>
                                      <ArrowSquareOut size={12} className="shrink-0" />
                                    </a>
                                  </div>
                                )}
                                {ev.trackedLink && (
                                  <div className="flex items-center justify-between gap-3">
                                    <span className="text-stone-500 shrink-0">Link hoàn tiền</span>
                                    <a
                                      href={ev.trackedLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-emerald-700 hover:underline inline-flex items-center gap-1 min-w-0"
                                      title={ev.trackedLink}
                                    >
                                      <span className="truncate max-w-[260px]">{ev.trackedLink}</span>
                                      <ArrowSquareOut size={12} className="shrink-0" />
                                    </a>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="bg-white border border-stone-200 rounded-lg p-3.5 space-y-2">
                              <div className="font-semibold text-stone-800">Chẩn đoán &amp; Đối chiếu</div>
                              <div className="space-y-1.5">
                                {ev.diagnostics.map((d) => (
                                  <div
                                    key={d.code}
                                    className={`px-2.5 py-2 rounded-md border text-[11px] leading-snug ${SEVERITY_BADGE[d.severity]}`}
                                  >
                                    <div className="font-semibold">{d.label}</div>
                                    <div className="opacity-90 mt-0.5">{d.detail}</div>
                                  </div>
                                ))}
                              </div>
                              {ev.matchedOrder && (
                                <div className="pt-2 border-t border-stone-100 text-[11px] text-stone-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <strong className="text-stone-800">Đơn khớp:</strong>
                                  <code className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-800">
                                    {ev.matchedOrder.orderId}
                                  </code>
                                  <span>Giá {formatVnd(ev.matchedOrder.orderValue)}</span>
                                  <span>· Hoa hồng {formatVnd(ev.matchedOrder.commissionAmount)}</span>
                                  <span className="text-emerald-700 font-semibold">
                                    · Hoàn khách {formatVnd(ev.matchedOrder.cashbackAmount)}
                                  </span>
                                  {ev.matchedOrder.note && (
                                    <span className="text-stone-500">· {ev.matchedOrder.note}</span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
