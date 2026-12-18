"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowClockwise,
  CaretDown,
  CaretRight,
  Globe,
  MagnifyingGlass,
  ShieldCheck,
  ShieldWarning,
  WarningCircle,
} from "@phosphor-icons/react";

interface SecuritySummary {
  total: number;
  blocked: number;
  foreignDomainEvents: number;
  scraperEvents: number;
  devtoolsEvents: number;
  rateLimitEvents: number;
  uniqueIps: number;
  uniqueForeignDomains: number;
}

interface ForeignDomainRow {
  domain: string;
  count: number;
  blockedCount: number;
  lastSeen: string;
  actions: string[];
}

interface SuspiciousIpRow {
  ip: string;
  country: string | null;
  city: string | null;
  count: number;
  blockedCount: number;
  lastSeen: string;
  topAction: string;
  sampleUa: string;
}

interface SecurityEventItem {
  id: string;
  createdAt: string;
  action: string;
  level: string;
  blocked: boolean;
  summary: string;
  ip: string;
  country: string | null;
  city: string | null;
  path: string;
  method: string;
  origin: string | null;
  referer: string | null;
  foreignHost: string | null;
  userAgent: string;
  signal: string | null;
  source: string;
}

const ACTION_META: Record<string, { label: string; tone: "red" | "amber" | "blue" }> = {
  clone_domain_detected: { label: "Domain Clone!", tone: "red" },
  foreign_origin_blocked: { label: "Domain lạ gọi API", tone: "red" },
  iframe_embed_detected: { label: "Nhúng Iframe lạ", tone: "red" },
  foreign_referer_visit: { label: "Nguồn domain lạ", tone: "blue" },
  scraper_blocked: { label: "Bot / Cào dữ liệu", tone: "amber" },
  recon_probe_blocked: { label: "Dò source-map / lỗi", tone: "amber" },
  tripwire_triggered: { label: "Bẫy Tripwire!", tone: "red" },
  automation_detected: { label: "Trình duyệt tự động", tone: "red" },
  rate_limit_exceeded: { label: "Vượt giới hạn tốc độ", tone: "amber" },
  devtools_detected: { label: "Mở DevTools / CDP", tone: "red" },
  devtools_shortcut: { label: "Bấm phím DevTools", tone: "amber" },
  invalid_go_token: { label: "Token /go giả mạo", tone: "red" },
  shared_bank_account_detected: { label: "Trùng STK nhiều TK", tone: "red" },
  withdraw_limit_exceeded: { label: "Bất thường rút tiền", tone: "amber" },
};

function formatVnTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      day: "2-digit",
      month: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getActionMeta(action: string) {
  return ACTION_META[action] || { label: action, tone: "blue" as const };
}

export function AdminSecurityTab({
  getHeaders,
}: {
  getHeaders: (json?: boolean) => Record<string, string> | Promise<Record<string, string>>;
}) {
  const [days, setDays] = useState<number>(7);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [summary, setSummary] = useState<SecuritySummary>({
    total: 0,
    blocked: 0,
    foreignDomainEvents: 0,
    scraperEvents: 0,
    devtoolsEvents: 0,
    rateLimitEvents: 0,
    uniqueIps: 0,
    uniqueForeignDomains: 0,
  });
  const [topForeignDomains, setTopForeignDomains] = useState<ForeignDomainRow[]>([]);
  const [topIps, setTopIps] = useState<SuspiciousIpRow[]>([]);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getHeaders(false);
      const qs = new URLSearchParams({
        days: String(days),
        type: typeFilter,
      });
      if (search.trim()) qs.set("q", search.trim());
      const res = await fetch(`/api/admin/security?${qs.toString()}`, { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Không thể tải dữ liệu bảo mật.");
      setSummary(data.summary);
      setTopForeignDomains(data.topForeignDomains || []);
      setTopIps(data.topIps || []);
      setEvents(data.events || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Lỗi tải giám sát bảo mật.");
    } finally {
      setLoading(false);
    }
  }, [days, typeFilter, search, getHeaders]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-stone-900 tracking-tight flex items-center gap-2">
            <ShieldWarning size={22} weight="fill" className="text-orange-600" />
            Bảo mật &amp; Nguồn bất thường
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Theo dõi domain lạ gọi sang, bản sao clone, bot cào dữ liệu, dò source-map và mở DevTools/CDP.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="h-9 rounded-lg border border-stone-200 bg-white px-3 text-xs font-semibold text-stone-700 outline-none focus:border-orange-500"
            aria-label="Khoảng thời gian"
          >
            <option value={1}>24 giờ qua</option>
            <option value={7}>7 ngày qua</option>
            <option value={14}>14 ngày qua</option>
            <option value={30}>30 ngày qua</option>
          </select>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-stone-200 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer disabled:opacity-60"
          >
            <ArrowClockwise size={15} className={loading ? "animate-spin" : ""} />
            Làm mới
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          <WarningCircle size={17} weight="fill" />
          <span>{error}</span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <div className="text-xs font-medium text-stone-500">Tổng cảnh báo ({days} ngày)</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-stone-900">{summary.total}</span>
            <span className="text-xs font-semibold text-red-600">Đã chặn: {summary.blocked}</span>
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <div className="text-xs font-medium text-stone-500">Domain lạ / Clone</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-red-600">{summary.uniqueForeignDomains}</span>
            <span className="text-xs text-stone-500">{summary.foreignDomainEvents} lượt gọi</span>
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <div className="text-xs font-medium text-stone-500">Bot cào &amp; Rate limit</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-amber-600">
              {summary.scraperEvents + summary.rateLimitEvents}
            </span>
            <span className="text-xs text-stone-500">{summary.uniqueIps} IP</span>
          </div>
        </div>

        <div className="rounded-xl border border-stone-200 bg-white p-4">
          <div className="text-xs font-medium text-stone-500">Mở DevTools / CDP</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-stone-900">{summary.devtoolsEvents}</span>
            <span className="text-xs text-stone-500">cảnh báo client</span>
          </div>
        </div>
      </div>

      {/* Top Foreign Domains & Top Suspicious IPs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 bg-stone-50/60">
            <h2 className="text-xs font-bold uppercase tracking-wide text-stone-700 flex items-center gap-1.5">
              <Globe size={15} weight="bold" className="text-red-500" />
              Domain lạ gọi sang / Clone
            </h2>
            <span className="text-[11px] font-semibold text-stone-500">
              {topForeignDomains.length} domain
            </span>
          </div>
          {topForeignDomains.length === 0 ? (
            <div className="px-4 py-7 text-center text-xs text-emerald-700 flex flex-col items-center gap-1.5">
              <ShieldCheck size={24} weight="fill" className="text-emerald-500" />
              <span>Chưa ghi nhận domain lạ nào gọi sang hoặc clone DealHoàn.</span>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
              {topForeignDomains.map((row) => (
                <div key={row.domain} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-900 truncate">{row.domain}</div>
                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      {row.actions.map((act) => {
                        const m = getActionMeta(act);
                        return (
                          <span
                            key={act}
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              m.tone === "red"
                                ? "bg-red-50 text-red-700"
                                : m.tone === "amber"
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-sky-50 text-sky-700"
                            }`}
                          >
                            {m.label}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-extrabold text-stone-900">{row.count} lượt</div>
                    <div className="text-[11px] text-stone-400">{formatVnTime(row.lastSeen)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 bg-stone-50/60">
            <h2 className="text-xs font-bold uppercase tracking-wide text-stone-700">
              IP / Nguồn bất thường nổi bật
            </h2>
            <span className="text-[11px] font-semibold text-stone-500">{topIps.length} IP</span>
          </div>
          {topIps.length === 0 ? (
            <div className="px-4 py-7 text-center text-xs text-emerald-700 flex flex-col items-center gap-1.5">
              <ShieldCheck size={24} weight="fill" className="text-emerald-500" />
              <span>Lưu lượng hiện tại ổn định, chưa có IP bất thường.</span>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto">
              {topIps.map((row) => {
                const meta = getActionMeta(row.topAction);
                return (
                  <div key={row.ip} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold font-mono text-stone-900">{row.ip}</span>
                        {row.country && (
                          <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                            {row.city ? `${row.city}, ${row.country}` : row.country}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-500 truncate mt-0.5">
                        {meta.label}
                        {row.sampleUa ? ` · ${row.sampleUa.slice(0, 56)}` : ""}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-extrabold text-stone-900">{row.count} lượt</div>
                      <div className="text-[11px] text-red-600 font-semibold">
                        Chặn {row.blockedCount}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Filter Bar + Events Table */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 border-b border-stone-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "all", label: "Tất cả" },
              { id: "foreign", label: "Domain lạ / Clone" },
              { id: "scraper", label: "Bot cào & Bẫy" },
              { id: "devtools", label: "DevTools / CDP" },
              { id: "rate_limit", label: "Rate limit" },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setTypeFilter(pill.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  typeFilter === pill.id
                    ? "bg-orange-600 text-white"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <MagnifyingGlass
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm IP, domain lạ, đường dẫn..."
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-stone-200 text-xs text-stone-800 outline-none focus:border-orange-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-100 bg-stone-50/70 text-[11px] font-bold text-stone-500 uppercase">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-3">Loại cảnh báo</th>
                <th className="py-2.5 px-3">IP / Khu vực</th>
                <th className="py-2.5 px-3">Domain lạ / Đường dẫn</th>
                <th className="py-2.5 px-3">Xử lý</th>
                <th className="py-2.5 px-4 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-xs">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-stone-400">
                    {loading ? "Đang tải sự kiện bảo mật..." : "Chưa có sự kiện bất thường trong khoảng thời gian này."}
                  </td>
                </tr>
              ) : (
                events.map((ev) => {
                  const meta = getActionMeta(ev.action);
                  const isOpen = expandedId === ev.id;
                  return (
                    <React.Fragment key={ev.id}>
                      <tr className="hover:bg-stone-50/60">
                        <td className="py-2.5 px-4 whitespace-nowrap text-stone-500 font-mono text-[11px]">
                          {formatVnTime(ev.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              meta.tone === "red"
                                ? "bg-red-50 text-red-700 border border-red-200/70"
                                : meta.tone === "amber"
                                  ? "bg-amber-50 text-amber-800 border border-amber-200/70"
                                  : "bg-sky-50 text-sky-700 border border-sky-200/70"
                            }`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-semibold text-stone-800">{ev.ip}</div>
                          {ev.country && (
                            <div className="text-[11px] text-stone-400">
                              {ev.city ? `${ev.city}, ${ev.country}` : ev.country}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 max-w-xs">
                          {ev.foreignHost && (
                            <div className="font-bold text-red-600 truncate">{ev.foreignHost}</div>
                          )}
                          <div className="text-stone-700 truncate">
                            <span className="font-mono text-[11px] text-stone-400 mr-1">
                              {ev.method}
                            </span>
                            {ev.path}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {ev.blocked ? (
                            <span className="inline-block rounded-md bg-red-600 text-white px-2 py-0.5 text-[10px] font-bold">
                              ĐÃ CHẶN
                            </span>
                          ) : (
                            <span className="inline-block rounded-md bg-stone-100 text-stone-600 px-2 py-0.5 text-[10px] font-semibold">
                              THEO DÕI
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? null : ev.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 hover:text-stone-900 cursor-pointer"
                          >
                            {isOpen ? <CaretDown size={13} /> : <CaretRight size={13} />}
                            Xem
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-stone-50/90">
                          <td colSpan={6} className="px-4 py-3 text-[11.5px] text-stone-700 space-y-1">
                            <div>
                              <strong>Tóm tắt:</strong> {ev.summary}
                            </div>
                            {ev.origin && (
                              <div className="break-all">
                                <strong>Origin:</strong> <span className="font-mono">{ev.origin}</span>
                              </div>
                            )}
                            {ev.referer && (
                              <div className="break-all">
                                <strong>Referer:</strong> <span className="font-mono">{ev.referer}</span>
                              </div>
                            )}
                            {ev.signal && (
                              <div>
                                <strong>Tín hiệu phát hiện:</strong>{" "}
                                <span className="font-mono text-red-700">{ev.signal}</span>
                              </div>
                            )}
                            {ev.userAgent && (
                              <div className="break-all">
                                <strong>User-Agent:</strong>{" "}
                                <span className="font-mono text-stone-500">{ev.userAgent}</span>
                              </div>
                            )}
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
      </div>
    </div>
  );
}
