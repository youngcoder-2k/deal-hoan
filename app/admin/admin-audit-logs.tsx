"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  ArrowClockwise,
  CaretDown,
  CaretRight,
  DownloadSimple,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { AUDIT_CATEGORY_LABELS, type AuditLogEntry } from "@/lib/audit/logger";
import { escapeCsvCell } from "@/lib/referral/csv";
import design from "./admin-users.module.css";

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

const ACTOR_LABELS: Record<string, string> = {
  admin: "Admin",
  user: "Khách",
  cron: "Tự động (Cron)",
  webhook: "Webhook",
  system: "Hệ thống",
};

const LEVEL_STYLES: Record<string, { label: string; dot: string; badge: string }> = {
  error: {
    label: "Lỗi",
    dot: "bg-red-500",
    badge: "bg-red-50 text-red-700 border-red-200",
  },
  warn: {
    label: "Cảnh báo",
    dot: "bg-amber-500",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
  },
  info: {
    label: "OK",
    dot: "bg-emerald-500",
    badge: "bg-stone-50 text-stone-600 border-stone-200",
  },
};

export function AdminAuditLogsTab({
  getHeaders,
  onToast,
  headerSlot,
}: {
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
  headerSlot?: React.ReactNode;
}) {
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [summary, setSummary] = useState({ total: 0, errors24h: 0, warns24h: 0, failedCount: 0 });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [level, setLevel] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== "all") qs.set("category", category);
      if (level !== "all") qs.set("level", level);
      if (query.trim()) qs.set("q", query.trim());
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      qs.set("limit", "150");

      const res = await fetch(`/api/admin/audit-logs?${qs.toString()}`, { headers: getHeaders() });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setEntries(Array.isArray(data.entries) ? data.entries : []);
        if (data.summary) setSummary(data.summary);
      } else {
        onToast(`⚠️ ${data.error || "Không thể tải nhật ký hệ thống."}`);
      }
    } catch {
      onToast("⚠️ Lỗi kết nối khi tải nhật ký hệ thống.");
    } finally {
      setLoading(false);
    }
  }, [category, level, query, fromDate, toDate, getHeaders, onToast]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLogs();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  const exportCsv = () => {
    const header = [
      "Thời gian",
      "Mức độ",
      "Trạng thái",
      "Tính năng",
      "Hành động",
      "Tác nhân",
      "Đối tượng",
      "Nội dung",
      "Chi tiết lỗi",
      "Metadata",
    ];
    const rows = [
      header.join(","),
      ...entries.map((e) =>
        [
          formatDateTime(e.created_at),
          e.level,
          e.status,
          AUDIT_CATEGORY_LABELS[e.category] || e.category,
          e.action,
          `${e.actor_type}:${e.actor_id || ""}`,
          e.target_id || "",
          e.summary,
          e.error_message || "",
          JSON.stringify(e.metadata || {}),
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dealhoan-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`✓ Đã xuất ${entries.length} dòng Nhật ký ra CSV!`);
  };

  const hasActiveFilters = Boolean(query.trim() || category !== "all" || level !== "all" || fromDate || toDate);

  return (
    <section className="flex flex-col gap-4">
      <div className={design.titleBar} style={{ marginBottom: 0 }}>
        <div className="flex items-center gap-3 flex-wrap">
          <h1>{headerSlot ? "Sổ cái & Nhật ký" : "Nhật ký hệ thống"}</h1>
          {headerSlot}
        </div>
        <div className="admin-actions-area">
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadLogs()}
            disabled={loading}
          >
            <ArrowClockwise size={16} className={loading ? "animate-spin" : ""} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            className="admin-btn-primary"
            onClick={exportCsv}
            disabled={entries.length === 0}
          >
            <DownloadSimple size={16} />
            <span>Xuất CSV</span>
          </button>
        </div>
      </div>

      {/* 4 KPI GỌN */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-stone-500">Bản ghi hiển thị</div>
          <div className="text-2xl font-bold text-stone-900 mt-1 tabular-nums">{summary.total}</div>
        </div>
        <button
          type="button"
          onClick={() => setLevel((prev) => (prev === "error" ? "all" : "error"))}
          className={`text-left rounded-xl px-4 py-3.5 border transition-colors cursor-pointer ${
            level === "error"
              ? "bg-red-50 border-red-300"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Lỗi (24h qua)</span>
            <span className="text-[11px] font-medium text-stone-400">
              {level === "error" ? "Đang lọc" : "Bấm để lọc"}
            </span>
          </div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summary.errors24h > 0 ? "text-red-600" : "text-stone-900"
            }`}
          >
            {summary.errors24h}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setLevel((prev) => (prev === "warn" ? "all" : "warn"))}
          className={`text-left rounded-xl px-4 py-3.5 border transition-colors cursor-pointer ${
            level === "warn"
              ? "bg-amber-50 border-amber-300"
              : "bg-white border-stone-200 hover:border-stone-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Cảnh báo (24h qua)</span>
            <span className="text-[11px] font-medium text-stone-400">
              {level === "warn" ? "Đang lọc" : "Bấm để lọc"}
            </span>
          </div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summary.warns24h > 0 ? "text-amber-600" : "text-stone-900"
            }`}
          >
            {summary.warns24h}
          </div>
        </button>
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-stone-500">Lỗi trong bộ lọc</div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              summary.failedCount > 0 ? "text-red-600" : "text-emerald-600"
            }`}
          >
            {summary.failedCount}
          </div>
        </div>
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
            placeholder="Tìm mã đơn, email, tên lỗi, nội dung..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-stone-200 text-xs text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-stone-400"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Tất cả tính năng</option>
          {Object.entries(AUDIT_CATEGORY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
        >
          <option value="all">Tất cả mức độ</option>
          <option value="error">Chỉ xem Lỗi</option>
          <option value="warn">Cảnh báo</option>
          <option value="info">Bình thường</option>
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
          title="Từ ngày"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-stone-200 text-xs text-stone-700 bg-white"
          title="Đến ngày"
        />
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setCategory("all");
              setLevel("all");
              setFromDate("");
              setToDate("");
            }}
            className="h-9 px-3 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-xs font-medium text-stone-600 cursor-pointer"
          >
            Đặt lại
          </button>
        )}
      </div>

      {/* BẢNG NHẬT KÝ */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-stone-50/80 border-b border-stone-200 text-stone-500">
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Thời gian</th>
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Tính năng</th>
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Tác nhân</th>
              <th className="py-3 px-4 font-semibold">Nội dung & Lỗi</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-stone-400">
                  Đang tải nhật ký…
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-stone-400">
                  Chưa có bản ghi nhật ký nào khớp bộ lọc.
                </td>
              </tr>
            ) : (
              entries.map((e) => {
                const lvl = LEVEL_STYLES[e.level] || LEVEL_STYLES.info;
                const isExpanded = expandedId === e.id;
                const formatted = formatDateTime(e.created_at);
                const [timePart, datePart] = formatted.split(" ");
                const hasMeta = e.metadata && Object.keys(e.metadata).length > 0;

                return (
                  <React.Fragment key={e.id}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : e.id)}
                      className={`border-b border-stone-100 last:border-b-0 cursor-pointer transition-colors ${
                        e.level === "error"
                          ? "bg-red-50/35 hover:bg-red-50/60"
                          : "hover:bg-stone-50/70"
                      }`}
                    >
                      <td className="py-3 px-4 align-top whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-stone-800">{timePart || formatted}</div>
                        {datePart && <div className="text-[11px] text-stone-400 mt-0.5">{datePart}</div>}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${lvl.badge}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${lvl.dot}`} />
                            {lvl.label}
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-stone-600 mt-1">
                          {AUDIT_CATEGORY_LABELS[e.category] || e.category}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-medium text-stone-800">
                          {ACTOR_LABELS[e.actor_type] || e.actor_type}
                        </div>
                        {e.actor_id && (
                          <div className="text-[11px] text-stone-400 mt-0.5 max-w-[160px] truncate" title={e.actor_id}>
                            {e.actor_id}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top max-w-[440px]">
                        <div className="font-semibold text-stone-900 text-[13px] leading-snug">
                          {e.summary}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1 text-[11px] text-stone-400 font-mono">
                          <span>{e.action}</span>
                          {e.target_id && <span>· {e.target_id}</span>}
                        </div>
                        {e.error_message && (
                          <div className="mt-1.5 px-2.5 py-1.5 rounded-md bg-red-50 border border-red-100 text-[11px] text-red-700 font-mono break-all">
                            {e.error_message}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        {hasMeta || e.error_message ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500">
                            {isExpanded ? <CaretDown size={13} /> : <CaretRight size={13} />}
                            <span>{isExpanded ? "Thu gọn" : "JSON"}</span>
                          </span>
                        ) : (
                          <span className="text-stone-300">—</span>
                        )}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-stone-50/90 border-b border-stone-200">
                        <td colSpan={5} className="px-4 py-3">
                          <pre className="text-[11px] font-mono text-stone-700 whitespace-pre-wrap break-all bg-white border border-stone-200 rounded-lg p-3 max-h-[260px] overflow-auto">
                            {JSON.stringify(
                              {
                                id: e.id,
                                action: e.action,
                                status: e.status,
                                actor: `${e.actor_type}:${e.actor_id || ""}`,
                                target: e.target_type ? `${e.target_type}:${e.target_id || ""}` : e.target_id,
                                error: e.error_message || undefined,
                                metadata: e.metadata,
                              },
                              null,
                              2
                            )}
                          </pre>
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
