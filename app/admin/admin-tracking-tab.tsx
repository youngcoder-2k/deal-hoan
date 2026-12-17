"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ArrowClockwise,
  ArrowSquareOut,
  CaretDown,
  CaretRight,
  CheckCircle,
  Clock,
  DeviceMobile,
  DownloadSimple,
  Info,
  MagnifyingGlass,
  WarningCircle,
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

function formatDateTime(iso?: string | null) {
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

function formatVnd(amount: number) {
  return `${Math.round(amount || 0).toLocaleString("vi-VN")}đ`;
}

const SEVERITY_BADGE: Record<DiagnosticSeverity, string> = {
  ok: "bg-emerald-50 text-emerald-700 border-emerald-200",
  info: "bg-sky-50 text-sky-700 border-sky-200",
  warn: "bg-amber-50 text-amber-800 border-amber-200",
  error: "bg-red-50 text-red-700 border-red-200",
};

const MATCH_STATUS_META: Record<
  DiagnosedTrackingEvent["matchStatus"],
  { label: string; className: string }
> = {
  matched: {
    label: "Đã khớp đơn",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  pending_window: {
    label: "Chờ sàn (T+1)",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  unmatched: {
    label: "Chưa thấy đơn",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  resolve_only: {
    label: "Chỉ dán link",
    className: "bg-stone-100 text-stone-600 border-stone-200",
  },
  failed: {
    label: "Lỗi link",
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
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setEvents(Array.isArray(data.events) ? data.events : []);
        if (data.summary) setSummary(data.summary);
      } else {
        onToast(`⚠️ ${data.error || "Không thể tải dữ liệu tracking click."}`);
      }
    } catch {
      onToast("⚠️ Lỗi kết nối khi tải dữ liệu tracking click.");
    } finally {
      setLoading(false);
    }
  }, [platform, eventKind, matchStatus, query, days, getHeaders, onToast]);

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
          formatDateTime(e.createdAt),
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

  const hasActiveFilters = Boolean(
    query.trim() || platform !== "all" || eventKind !== "all" || matchStatus !== "all" || days !== "14"
  );

  return (
    <section className="flex flex-col gap-4">
      <div className={design.titleBar} style={{ marginBottom: 0 }}>
        <div className="flex items-center gap-3 flex-wrap">
          <h1>{headerSlot ? "Sổ cái & Tracking" : "Tracking Click & Chẩn đoán đơn"}</h1>
          {headerSlot}
        </div>
        <div className="admin-actions-area">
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

      {/* GHI CHÚ PHẠM VI TRACKING */}
      <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 leading-relaxed">
        <Info size={16} className="shrink-0 mt-0.5 text-amber-700" weight="fill" />
        <div>
          <strong className="font-semibold">Phạm vi truy vết:</strong> DealHoàn ghi nhận đầy đủ khi khách{" "}
          <strong>dán link</strong>, <strong>bấm Đặt món / Mua ngay</strong>, <strong>Copy link</strong>, kèm{" "}
          <strong>trình duyệt (Zalo/FB WebView vs Safari/Chrome)</strong>, <strong>mã quán ShopeeFood</strong>, rồi tự động đối chiếu với đơn đồng bộ trong 72h.{" "}
          <span className="text-amber-800">
            Lưu ý: Shopee không trả mã lỗi cho click không ra đơn (chỉ trả <code>fraud_reason</code> khi đơn đã ghi nhận rồi bị từ chối).
          </span>
        </div>
      </div>

      {/* 4 KPI */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setEventKind((prev) => (prev === "click" ? "all" : "click"));
            setMatchStatus("all");
          }}
          className={`text-left rounded-xl px-4 py-3.5 border transition-colors cursor-pointer ${
            eventKind === "click" && matchStatus === "all"
              ? "bg-stone-100 border-stone-400"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Lượt bấm Đặt / Copy</span>
            <span className="text-[11px] text-stone-400">Food: {summary.shopeeFoodClicks}</span>
          </div>
          <div className="text-2xl font-bold text-stone-900 mt-1 tabular-nums">{summary.totalClicks}</div>
        </button>

        <button
          type="button"
          onClick={() => setMatchStatus((prev) => (prev === "matched" ? "all" : "matched"))}
          className={`text-left rounded-xl px-4 py-3.5 border transition-colors cursor-pointer ${
            matchStatus === "matched"
              ? "bg-emerald-50 border-emerald-300"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Đã khớp đơn sàn</span>
            <CheckCircle size={15} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{summary.matchedCount}</div>
        </button>

        <button
          type="button"
          onClick={() => setMatchStatus((prev) => (prev === "unmatched" ? "all" : "unmatched"))}
          className={`text-left rounded-xl px-4 py-3.5 border transition-colors cursor-pointer ${
            matchStatus === "unmatched"
              ? "bg-amber-50 border-amber-300"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Quá hạn chưa thấy đơn</span>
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
          className={`text-left rounded-xl px-4 py-3.5 border transition-colors cursor-pointer ${
            matchStatus === "in_app_risk"
              ? "bg-red-50 border-red-300"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Rủi ro Zalo/FB WebView</span>
            <WarningCircle size={15} className="text-red-500" />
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

      {/* BỘ LỌC */}
      <div className="bg-white border border-stone-200 rounded-xl p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <MagnifyingGlass
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm email, sub_id, tên quán, restaurantId, link..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-stone-200 text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-stone-400"
          />
        </div>
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Tất cả sàn</option>
          <option value="ShopeeFood">ShopeeFood</option>
          <option value="Shopee">Shopee</option>
          <option value="Lazada">Lazada</option>
          <option value="TikTok Shop">TikTok Shop</option>
        </select>
        <select
          value={eventKind}
          onChange={(e) => setEventKind(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Tất cả hành động</option>
          <option value="click">Chỉ lượt bấm Đặt / Copy</option>
          <option value="resolve">Chỉ lượt dán kiểm tra</option>
          <option value="error">Chỉ lỗi kiểm tra</option>
        </select>
        <select
          value={matchStatus}
          onChange={(e) => setMatchStatus(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Tất cả đối chiếu</option>
          <option value="matched">Đã khớp đơn</option>
          <option value="pending_window">Chờ sàn (T+1)</option>
          <option value="unmatched">Quá hạn chưa thấy đơn</option>
          <option value="resolve_only">Chỉ dán chưa bấm</option>
          <option value="in_app_risk">Mở trong Zalo/FB WebView</option>
          <option value="failed">Lỗi link</option>
        </select>
        <select
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="3">3 ngày qua</option>
          <option value="7">7 ngày qua</option>
          <option value="14">14 ngày qua</option>
          <option value="30">30 ngày qua</option>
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
            className="h-9 px-3 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-xs font-medium text-stone-600 cursor-pointer"
          >
            Đặt lại
          </button>
        )}
      </div>

      {/* BẢNG TRACKING */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-stone-50/80 border-b border-stone-200 text-stone-500">
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Thời gian</th>
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Khách hàng</th>
              <th className="py-3 px-4 font-semibold">Sàn & Quán / Sản phẩm</th>
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Trình duyệt</th>
              <th className="py-3 px-4 font-semibold">Đối chiếu & Chẩn đoán</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-stone-400">
                  Đang tải dữ liệu tracking…
                </td>
              </tr>
            ) : events.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-stone-400">
                  Chưa có lượt dán link / bấm đặt hàng nào trong khung thời gian đã chọn.
                  <div className="text-[11px] text-stone-400 mt-1">
                    Các lượt khách dán link và bấm Đặt món / Mua ngay từ bây giờ sẽ tự động ghi nhận tại đây.
                  </div>
                </td>
              </tr>
            ) : (
              events.map((ev) => {
                const isExpanded = expandedId === ev.id;
                const formatted = formatDateTime(ev.createdAt);
                const [timePart, datePart] = formatted.split(" ");
                const statusMeta = MATCH_STATUS_META[ev.matchStatus] || MATCH_STATUS_META.pending_window;

                return (
                  <React.Fragment key={ev.id}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : ev.id)}
                      className={`border-b border-stone-100 last:border-b-0 cursor-pointer transition-colors ${
                        ev.isInAppBrowser && ev.matchStatus !== "matched"
                          ? "bg-red-50/30 hover:bg-red-50/55"
                          : "hover:bg-stone-50/70"
                      }`}
                    >
                      <td className="py-3 px-4 align-top whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-stone-800">{timePart || formatted}</div>
                        {datePart && <div className="text-[11px] text-stone-400 mt-0.5">{datePart}</div>}
                        <div className="text-[11px] text-stone-500 mt-1 font-medium">{ev.actionLabel}</div>
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-semibold text-stone-800 max-w-[180px] truncate" title={ev.userEmail || ev.userId || "Khách chưa đăng nhập"}>
                          {ev.userEmail || ev.userName || (ev.userId ? `${ev.userId.slice(0, 8)}…` : "Khách (Guest)")}
                        </div>
                        {ev.subId && (
                          <div className="text-[11px] font-mono text-stone-400 mt-0.5 max-w-[170px] truncate" title={ev.subId}>
                            {ev.subId}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top max-w-[290px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-stone-100 text-stone-700 font-semibold text-[11px]">
                            {ev.platform}
                          </span>
                          {ev.restaurantId && (
                            <span className="text-[11px] font-mono text-stone-400">
                              #{ev.restaurantId}
                            </span>
                          )}
                          {ev.hasContract === false && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[10px] font-semibold">
                              has_contract=false
                            </span>
                          )}
                        </div>
                        <div className="font-medium text-stone-900 mt-1 line-clamp-2" title={ev.productName}>
                          {ev.productName}
                        </div>
                        {(ev.orderValue > 0 || ev.cashbackAmount > 0) && (
                          <div className="text-[11px] text-stone-500 mt-0.5 tabular-nums">
                            {ev.orderValue > 0 ? `Giá ${formatVnd(ev.orderValue)}` : ""}
                            {ev.orderValue > 0 && ev.cashbackAmount > 0 ? " · " : ""}
                            {ev.cashbackAmount > 0 ? `Hoàn dự kiến ${formatVnd(ev.cashbackAmount)}` : ""}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                            ev.isInAppBrowser
                              ? "bg-red-50 text-red-700 border-red-200"
                              : "bg-stone-50 text-stone-700 border-stone-200"
                          }`}
                        >
                          <DeviceMobile size={12} />
                          {ev.browserLabel}
                        </span>
                      </td>

                      <td className="py-3 px-4 align-top max-w-[340px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusMeta.className}`}
                          >
                            {statusMeta.label}
                          </span>
                          {ev.diagnostics
                            .filter((d) => d.code !== "order_matched" && d.code !== "within_reporting_window")
                            .slice(0, 2)
                            .map((d) => (
                              <span
                                key={d.code}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${SEVERITY_BADGE[d.severity]}`}
                              >
                                {d.label}
                              </span>
                            ))}
                        </div>
                        <div className="text-[11px] text-stone-600 mt-1 leading-snug line-clamp-2">
                          {ev.primaryVerdict}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500">
                          {isExpanded ? <CaretDown size={13} /> : <CaretRight size={13} />}
                          <span>{isExpanded ? "Thu gọn" : "Xem"}</span>
                        </span>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-stone-50/90 border-b border-stone-200">
                        <td colSpan={6} className="px-4 py-3.5">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                            <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-2">
                              <div className="font-semibold text-stone-800">Chi tiết link & thiết bị</div>
                              <div className="space-y-1 text-[11px] text-stone-600 break-all">
                                <div>
                                  <span className="font-medium text-stone-500">Sub ID: </span>
                                  <code className="text-stone-800">{ev.subId || "—"}</code>
                                </div>
                                {ev.restaurantId && (
                                  <div>
                                    <span className="font-medium text-stone-500">Restaurant ID: </span>
                                    <code className="text-stone-800">{ev.restaurantId}</code>
                                    {ev.brandId ? ` · Brand #${ev.brandId}` : ""}
                                    {ev.hasContract !== null ? ` · has_contract=${String(ev.hasContract)}` : ""}
                                  </div>
                                )}
                                {ev.rawUrl && (
                                  <div>
                                    <span className="font-medium text-stone-500">Link khách dán: </span>
                                    <a
                                      href={ev.rawUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-sky-700 hover:underline inline-flex items-center gap-0.5"
                                    >
                                      {ev.rawUrl}
                                      <ArrowSquareOut size={11} />
                                    </a>
                                  </div>
                                )}
                                {ev.trackedLink && (
                                  <div>
                                    <span className="font-medium text-stone-500">Link hoàn tiền tạo ra: </span>
                                    <a
                                      href={ev.trackedLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="text-emerald-700 hover:underline inline-flex items-center gap-0.5"
                                    >
                                      {ev.trackedLink}
                                      <ArrowSquareOut size={11} />
                                    </a>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-2">
                              <div className="font-semibold text-stone-800">Chẩn đoán tự động</div>
                              <div className="space-y-1.5">
                                {ev.diagnostics.map((d) => (
                                  <div
                                    key={d.code}
                                    className={`px-2.5 py-1.5 rounded-md border text-[11px] leading-snug ${SEVERITY_BADGE[d.severity]}`}
                                  >
                                    <div className="font-semibold">{d.label}</div>
                                    <div className="opacity-90 mt-0.5">{d.detail}</div>
                                  </div>
                                ))}
                              </div>
                              {ev.matchedOrder && (
                                <div className="pt-1 border-t border-stone-100 text-[11px] text-stone-600">
                                  <strong>Đơn khớp:</strong> <code>{ev.matchedOrder.orderId}</code> · Giá{" "}
                                  {formatVnd(ev.matchedOrder.orderValue)} · Hoa hồng{" "}
                                  {formatVnd(ev.matchedOrder.commissionAmount)} · Hoàn khách{" "}
                                  {formatVnd(ev.matchedOrder.cashbackAmount)}
                                  {ev.matchedOrder.note ? ` · Ghi chú: ${ev.matchedOrder.note}` : ""}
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
