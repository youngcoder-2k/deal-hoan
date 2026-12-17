"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  ArrowClockwise,
  CaretDown,
  CaretUp,
  CheckCircle,
  DownloadSimple,
  Gift,
  LockKey,
  MagnifyingGlass,
  ShieldCheck,
  ShieldWarning,
  XCircle,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  DEFAULT_REFERRAL_SETTINGS,
  FRAUD_REASON_LABELS,
  LEDGER_ENTRY_LABELS,
  type LedgerReconciliationRow,
  type ReferralSettings,
  type WalletLedgerEntry,
} from "@/lib/referral/types";
import { escapeCsvCell } from "@/lib/referral/csv";
import design from "./admin-users.module.css";

function formatVnd(n: number) {
  return `${Math.round(n || 0).toLocaleString("vi-VN")}đ`;
}

function formatSignedVnd(n: number) {
  const val = Math.round(n || 0);
  if (val === 0) return "—";
  return `${val > 0 ? "+" : ""}${val.toLocaleString("vi-VN")}đ`;
}

function formatDateTime(iso?: string | null) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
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

/* ============================================================================
 * 1. CARD CẤU HÌNH CHƯƠNG TRÌNH GIỚI THIỆU (nhúng trong tab Cài đặt /admin)
 * ============================================================================ */
export function AdminReferralSettingsCard({
  referralSettings,
  userCashbackPercent,
  onChange,
}: {
  referralSettings: ReferralSettings;
  userCashbackPercent: number;
  onChange: (next: ReferralSettings) => void;
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const s = { ...DEFAULT_REFERRAL_SETTINGS, ...referralSettings };
  const cashbackPct = userCashbackPercent || 88;
  const marginPct = Math.max(0.1, 100 - cashbackPct);
  const sharePct = Math.max(0, Math.min(50, Number(s.referrerCommissionSharePercent ?? 5)));
  const bRetainPct = Number((100 - sharePct).toFixed(1));
  const totalPoolAtUnlock =
    bRetainPct > 0 ? s.refereeMinQualifyingCashback / (bRetainPct / 100) : s.refereeMinQualifyingCashback;
  const estProfitFromB = Math.round((totalPoolAtUnlock * marginPct) / cashbackPct);
  const totalFixedBonus = s.referrerReward + s.refereeReward;
  const netDelta = estProfitFromB - totalFixedBonus;

  const updateField = <K extends keyof ReferralSettings>(key: K, value: ReferralSettings[K]) => {
    onChange({ ...s, [key]: value });
  };

  const activeGuardSummary = [
    s.blockSameDevice ? "Chặn trùng máy" : null,
    s.blockSameBankAccount ? "Duyệt trùng STK" : null,
    `IP ${s.flagSameIpHours}h (tối đa ${s.maxReferralsPerIp7d}/7 ngày)`,
    s.maxAccountAgeDays > 0 ? `TK mới ≤ ${s.maxAccountAgeDays} ngày` : "Không giới hạn tuổi TK",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="bg-white border border-[#dfe5ed] rounded-xl p-6 mt-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div>
          <h2 className="text-base font-bold text-[#17212f] flex items-center gap-2 m-0">
            <Gift size={20} weight="duotone" className="text-[#ee4c23]" />
            <span>Chương trình Giới thiệu bạn bè</span>
          </h2>
          <p className="text-xs text-[#657084] mt-1 mb-0">
            Người mời (A) nhận % hoa hồng trọn đời · Bạn mới (B) nhận quà chào mừng khi đạt mốc hoàn tiền.
          </p>
        </div>
        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none px-3.5 py-2 rounded-lg border border-[#dfe5ed] bg-[#f8fafc] hover:border-[#cbd5e1] transition-colors">
          <input
            type="checkbox"
            checked={s.enabled}
            onChange={(e) => updateField("enabled", e.target.checked)}
            className="w-4 h-4 accent-[#ee4c23]"
          />
          <span className={`text-xs font-bold ${s.enabled ? "text-[#047857]" : "text-[#64748b]"}`}>
            {s.enabled ? "Đang bật" : "Đang tắt"}
          </span>
        </label>
      </div>

      {/* 2 nhóm cấu hình chính: Người mời (A) & Bạn mới (B) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Khối A */}
        <div className="lg:col-span-5 rounded-xl border border-[#ffe4d6] bg-[#fffaf7] p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-[#c83e19] mb-2.5">
              1. Quyền lợi Người mời (A)
            </div>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#334155]">
              <span>Hoa hồng trọn đời trên mỗi đơn của B</span>
              <div className="relative flex items-center">
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={0.5}
                  value={s.referrerCommissionSharePercent}
                  onChange={(e) =>
                    updateField(
                      "referrerCommissionSharePercent",
                      Math.max(0, Math.min(50, Number(e.target.value) || 0))
                    )
                  }
                  className="w-full h-10 pl-3 pr-10 rounded-lg border border-[#f5c2ad] text-base font-extrabold text-[#ee4c23] bg-white focus:border-[#ee4c23] outline-none"
                />
                <span className="absolute right-3 text-xs font-bold text-[#94a3b8]">%</span>
              </div>
            </label>
          </div>
          <p className="text-[11.5px] text-[#64748b] m-0 leading-relaxed">
            Tự tách <strong className="text-[#ee4c23]">{sharePct}%</strong> từ quỹ hoàn đơn của B (B nhận{" "}
            <strong className="text-[#17212f]">{bRetainPct}%</strong>). Biên DealHoàn giữ nguyên{" "}
            <strong className="text-[#047857]">{marginPct.toFixed(1)}%</strong>.
          </p>
        </div>

        {/* Khối B */}
        <div className="lg:col-span-7 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-[#334155] mb-2.5">
              2. Quà chào mừng Bạn mới (B)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                <span>Tiền thưởng</span>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={s.refereeReward}
                    onChange={(e) => updateField("refereeReward", Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 pl-3 pr-8 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                  />
                  <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">đ</span>
                </div>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                <span>Mốc mở khóa</span>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={s.refereeMinQualifyingCashback}
                    onChange={(e) =>
                      updateField("refereeMinQualifyingCashback", Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full h-10 pl-3 pr-8 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                  />
                  <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">đ</span>
                </div>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                <span>Thời hạn</span>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={s.expiryDays}
                    onChange={(e) =>
                      updateField("expiryDays", Math.max(1, Math.min(365, Number(e.target.value) || 90)))
                    }
                    className="w-full h-10 pl-3 pr-12 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                  />
                  <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">ngày</span>
                </div>
              </label>
            </div>
          </div>
          <p className="text-[11.5px] text-[#64748b] m-0 leading-relaxed">
            B nhận <strong className="text-[#17212f]">{formatVnd(s.refereeReward)}</strong> đang khóa, tự mở khóa khi tích lũy đủ{" "}
            <strong className="text-[#17212f]">{formatVnd(s.refereeMinQualifyingCashback)}</strong> tiền hoàn đã duyệt trong{" "}
            <strong className="text-[#17212f]">{s.expiryDays} ngày</strong>.
          </p>
        </div>
      </div>

      {/* Tóm tắt dòng tiền gọn 3 cột */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
        <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-[#64748b]">Chia quỹ hoàn đơn của B</div>
          <div className="text-sm font-bold text-[#17212f] mt-0.5">
            A <span className="text-[#ee4c23]">{sharePct}%</span> · B {bRetainPct}%
          </div>
        </div>
        <div className="rounded-lg border border-[#e2e8f0] bg-white px-3.5 py-2.5">
          <div className="text-[11px] font-semibold text-[#64748b]">
            Lãi DealHoàn tại mốc {formatVnd(s.refereeMinQualifyingCashback)}
          </div>
          <div className="text-sm font-bold text-[#047857] mt-0.5">
            +{formatVnd(estProfitFromB)}{" "}
            <span className="text-[11px] font-medium text-[#64748b]">(biên {marginPct.toFixed(1)}%)</span>
          </div>
        </div>
        <div
          className={`rounded-lg border px-3.5 py-2.5 ${
            netDelta >= 0 ? "border-[#bbf7d0] bg-[#f0fdf4]" : "border-[#fde68a] bg-[#fffbeb]"
          }`}
        >
          <div className="text-[11px] font-semibold text-[#64748b]">
            {netDelta >= 0 ? "Lãi ròng ngay tại mốc mở khóa" : "Chi phí kéo 1 user tại mốc mở khóa"}
          </div>
          <div className={`text-sm font-bold mt-0.5 ${netDelta >= 0 ? "text-[#047857]" : "text-[#b45309]"}`}>
            {netDelta >= 0 ? `+${formatVnd(netDelta)}` : formatVnd(netDelta)}
            <span className="text-[11px] font-medium text-[#64748b]">
              {" "}
              (thưởng {formatVnd(totalFixedBonus)})
            </span>
          </div>
        </div>
      </div>

      {/* Chống gian lận & Tùy chọn nâng cao (thu gọn mặc định cho thoáng) */}
      <div className="mt-4 pt-3.5 border-t border-[#eef2f6]">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full flex items-center justify-between gap-3 text-left bg-transparent border-0 p-0 cursor-pointer group"
          aria-expanded={showAdvanced}
        >
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <ShieldCheck size={17} weight="duotone" className="text-[#047857] shrink-0" />
            <span className="text-xs font-bold text-[#334155] group-hover:text-[#ee4c23] transition-colors">
              Chống gian lận &amp; Tùy chọn nâng cao
            </span>
            {!showAdvanced && (
              <span className="text-[11.5px] text-[#64748b] truncate">{activeGuardSummary}</span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#64748b] group-hover:text-[#ee4c23] shrink-0">
            {showAdvanced ? (
              <>
                Thu gọn <CaretUp size={14} weight="bold" />
              </>
            ) : (
              <>
                Tùy chỉnh <CaretDown size={14} weight="bold" />
              </>
            )}
          </span>
        </button>

        {showAdvanced && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={s.blockSameDevice}
                  onChange={(e) => updateField("blockSameDevice", e.target.checked)}
                  className="w-4 h-4 accent-[#ee4c23]"
                />
                <span>Chặn trùng thiết bị (Device ID &amp; Fingerprint)</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={s.blockSameBankAccount}
                  onChange={(e) => updateField("blockSameBankAccount", e.target.checked)}
                  className="w-4 h-4 accent-[#ee4c23]"
                />
                <span>Chuyển duyệt tay khi trùng STK ngân hàng</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                <span>Cảnh báo trùng IP trong</span>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={s.flagSameIpHours}
                    onChange={(e) => updateField("flagSameIpHours", Math.max(1, Number(e.target.value) || 24))}
                    className="w-full h-9 pl-3 pr-10 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                  />
                  <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">giờ</span>
                </div>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                <span>Tối đa mỗi IP / 7 ngày</span>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={s.maxReferralsPerIp7d}
                    onChange={(e) => updateField("maxReferralsPerIp7d", Math.max(1, Number(e.target.value) || 3))}
                    className="w-full h-9 pl-3 pr-12 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                  />
                  <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">lượt</span>
                </div>
              </label>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                <span>Cho nhập mã với TK mới trong</span>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={0}
                    max={3650}
                    value={s.maxAccountAgeDays}
                    onChange={(e) =>
                      updateField(
                        "maxAccountAgeDays",
                        Math.max(0, Math.min(3650, Number(e.target.value) || 0))
                      )
                    }
                    className="w-full h-9 pl-3 pr-12 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                  />
                  <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">ngày</span>
                </div>
              </label>
            </div>

            <div className="pt-3 border-t border-dashed border-[#e2e8f0]">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#64748b] mb-2">
                Thưởng cố định thêm cho A (tùy chọn — để 0 nếu chỉ dùng hoa hồng %)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                  <span>Thưởng cố định cho A</span>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={s.referrerReward}
                      onChange={(e) => updateField("referrerReward", Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-9 pl-3 pr-8 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                    />
                    <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">đ</span>
                  </div>
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569]">
                  <span>Mốc mở khóa của A (0 = không yêu cầu)</span>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      min={0}
                      step={5000}
                      value={s.referrerMinQualifyingCashback}
                      onChange={(e) =>
                        updateField("referrerMinQualifyingCashback", Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full h-9 pl-3 pr-8 rounded-lg border border-[#cbd5e1] text-sm font-bold text-[#17212f] bg-white focus:border-[#ee4c23] outline-none"
                    />
                    <span className="absolute right-2.5 text-xs font-semibold text-[#94a3b8]">đ</span>
                  </div>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. TAB QUẢN LÝ GIỚI THIỆU BẠN BÈ (/admin -> Giới thiệu)
 * ============================================================================ */
interface AdminReferralRow {
  id: string;
  referrer_id: string;
  referee_id: string;
  ref_code: string;
  status: string;
  referrer_reward: number;
  referee_reward: number;
  referrer_min_qualifying: number;
  referee_min_qualifying: number;
  fraud_status: string;
  fraud_reasons: string[];
  expires_at: string;
  unlocked_at?: string | null;
  created_at: string;
  decision_note?: string | null;
  referrerEmail: string;
  referrerName: string;
  referrerRefCode: string;
  referrerBankAccountNo: string;
  referrerQualifying: number;
  refereeEmail: string;
  refereeName: string;
  refereeRefCode: string;
  refereeBankAccountNo: string;
  refereeQualifying: number;
  commissionPending?: number;
  commissionCompleted?: number;
  commissionOrderCount?: number;
}

export function AdminReferralsTab({
  getHeaders,
  onToast,
}: {
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
}) {
  const [rows, setRows] = useState<AdminReferralRow[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    locked: 0,
    reviewPending: 0,
    unlocked: 0,
    expired: 0,
    revoked: 0,
    totalLockedAmount: 0,
    totalUnlockedAmount: 0,
    totalCommissionPending: 0,
    totalCommissionCompleted: 0,
  });
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const getHeadersRef = useRef(getHeaders);
  const onToastRef = useRef(onToast);
  useEffect(() => {
    getHeadersRef.current = getHeaders;
    onToastRef.current = onToast;
  });

  const loadData = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (query.trim()) qs.set("q", query.trim());
      const res = await fetch(`/api/admin/referrals?${qs.toString()}`, {
        headers: getHeadersRef.current(),
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setRows(data.referrals || []);
        if (data.stats) setStats(data.stats);
        setWarning(data.warning || null);
      } else {
        onToastRef.current("⚠️ " + (data.error || "Không thể tải dữ liệu giới thiệu."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối khi tải dữ liệu giới thiệu.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, query]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const handleDecision = async (referralId: string, action: "approve" | "revoke") => {
    const promptMsg =
      action === "approve"
        ? "Xác nhận DUYỆT MỞ KHÓA thưởng chào mừng sang số dư khả dụng cho người được mời (B).\nNhập ghi chú kiểm toán (có thể để trống):"
        : "Xác nhận THU HỒI khoản thưởng Đang khóa này (sẽ trừ locked_balance và ghi Sổ cái).\nNhập lý do thu hồi (có thể để trống):";
    const defaultNote =
      action === "approve"
        ? "Admin duyệt mở khóa hợp lệ"
        : "Thu hồi do nghi ngờ gian lận / vi phạm chính sách";
    let note = "";
    if (typeof window !== "undefined") {
      const entered = window.prompt(promptMsg, defaultNote);
      if (entered === null) return;
      note = entered.trim();
    }

    setBusyId(referralId);
    try {
      const res = await fetch("/api/admin/referrals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...getHeaders() },
        body: JSON.stringify({ referralId, action, note: note || undefined }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onToast(data.message || "Đã cập nhật.");
        void loadData();
      } else {
        onToast("⚠️ " + (data.error || "Không thể xử lý."));
      }
    } catch {
      onToast("⚠️ Lỗi kết nối máy chủ.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSweep = async () => {
    setSweeping(true);
    try {
      const res = await fetch("/api/admin/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeaders() },
        body: JSON.stringify({ action: "evaluate_all" }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        onToast("✓ " + (data.message || "Đã rà soát mở khóa & hết hạn."));
        void loadData();
      } else {
        onToast("⚠️ " + (data.error || "Rà soát thất bại."));
      }
    } catch {
      onToast("⚠️ Lỗi kết nối khi rà soát.");
    } finally {
      setSweeping(false);
    }
  };

  const statusBadge = (st: string) => {
    const map: Record<string, { label: string; cls: string }> = {
      locked: { label: "Đang khóa", cls: "bg-amber-50 text-amber-800 border-amber-200" },
      review_pending: { label: "Chờ Admin duyệt", cls: "bg-blue-50 text-blue-800 border-blue-200" },
      unlocked: { label: "Đã mở khóa", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
      expired: { label: "Hết hạn", cls: "bg-stone-100 text-stone-600 border-stone-200" },
      revoked: { label: "Đã thu hồi", cls: "bg-red-50 text-red-700 border-red-200" },
    };
    const item = map[st] || { label: st, cls: "bg-stone-100 text-stone-700 border-stone-200" };
    return (
      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${item.cls}`}>
        {item.label}
      </span>
    );
  };

  return (
    <section>
      <div className={design.titleBar}>
        <div>
          <h1>Chương trình Giới thiệu bạn bè</h1>
        </div>
        <div className="admin-actions-area">
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadData()}
            disabled={loading}
          >
            <ArrowClockwise size={17} className={loading ? "animate-spin" : ""} />
            <span>Làm mới</span>
          </button>
          <button
            type="button"
            className="admin-btn-primary"
            onClick={handleSweep}
            disabled={sweeping}
          >
            <LockKey size={17} weight="bold" />
            <span>{sweeping ? "Đang rà soát…" : "Rà soát mở khóa & hết hạn"}</span>
          </button>
        </div>
      </div>

      {warning && (
        <div className="mb-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
          <WarningCircle size={18} weight="fill" className="shrink-0 text-amber-600" />
          <span>{warning}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-stone-500">Tổng lượt giới thiệu</div>
          <div className="text-2xl font-bold text-stone-900 mt-1 tabular-nums">{stats.total}</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-stone-500">Cần Admin duyệt</div>
          <div
            className={`text-2xl font-bold mt-1 tabular-nums ${
              stats.reviewPending > 0 ? "text-amber-600" : "text-stone-900"
            }`}
          >
            {stats.reviewPending}
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-stone-500">Thưởng B đang khóa</div>
          <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">
            {formatVnd(stats.totalLockedAmount)}
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl px-4 py-3.5">
          <div className="text-xs font-medium text-stone-500">Hoa hồng 5% cho A</div>
          <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">
            {formatVnd(stats.totalCommissionCompleted || 0)}
          </div>
          {(stats.totalCommissionPending || 0) > 0 && (
            <div className="text-[11px] font-medium text-amber-700 mt-0.5 tabular-nums">
              +{formatVnd(stats.totalCommissionPending || 0)} chờ duyệt
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#dfe5ed] rounded-xl p-4 mb-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64748b]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo email, tên, mã mời A hoặc B..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#cbd5e1] text-sm outline-none focus:border-[#ee4c23]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 px-3 rounded-lg border border-[#cbd5e1] text-sm bg-white outline-none focus:border-[#ee4c23]"
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="review_pending">Chờ Admin duyệt ({stats.reviewPending})</option>
          <option value="locked">Đang khóa ({stats.locked})</option>
          <option value="unlocked">Đã mở khóa ({stats.unlocked})</option>
          <option value="expired">Hết hạn ({stats.expired})</option>
          <option value="revoked">Đã thu hồi ({stats.revoked})</option>
        </select>
      </div>

      <div className="bg-white border border-[#dfe5ed] rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#f8fafc] border-b border-[#e2e8f0] text-[#475569]">
              <th className="p-3 font-bold">Người mời (A)</th>
              <th className="p-3 font-bold">Người được mời (B)</th>
              <th className="p-3 font-bold">Tiến độ mốc</th>
              <th className="p-3 font-bold">Thưởng (A / B)</th>
              <th className="p-3 font-bold">Chống gian lận</th>
              <th className="p-3 font-bold">Trạng thái &amp; Hạn</th>
              <th className="p-3 font-bold text-right">Hành động</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-[#64748b]">
                  Đang tải danh sách giới thiệu…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-[#64748b]">
                  Chưa có lượt giới thiệu nào khớp bộ lọc.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const sameBank =
                  Boolean(r.referrerBankAccountNo) &&
                  Boolean(r.refereeBankAccountNo) &&
                  r.referrerBankAccountNo.replace(/\D/g, "") === r.refereeBankAccountNo.replace(/\D/g, "");
                const reasons = Array.isArray(r.fraud_reasons) ? r.fraud_reasons : [];
                return (
                  <tr key={r.id} className="border-b border-[#f1f5f9] hover:bg-[#fffbf8]">
                    <td className="p-3 align-top">
                      <div className="font-bold text-[#17212f]">{r.referrerName}</div>
                      <div className="text-[#64748b]">{r.referrerEmail}</div>
                      <div className="text-[11px] font-mono text-[#94a3b8]">
                        {r.referrerRefCode}
                        {r.referrerBankAccountNo ? ` · STK: ${r.referrerBankAccountNo}` : ""}
                      </div>
                    </td>
                    <td className="p-3 align-top">
                      <div className="font-bold text-[#17212f]">{r.refereeName}</div>
                      <div className="text-[#64748b]">{r.refereeEmail}</div>
                      <div className="text-[11px] font-mono text-[#94a3b8]">
                        {r.refereeRefCode}
                        {r.refereeBankAccountNo ? ` · STK: ${r.refereeBankAccountNo}` : ""}
                      </div>
                    </td>
                    <td className="p-3 align-top whitespace-nowrap">
                      {r.referrer_min_qualifying > 0 && (
                        <div className="mb-1">
                          A:{" "}
                          <strong
                            className={
                              r.referrerQualifying >= r.referrer_min_qualifying ? "text-[#047857]" : "text-[#b45309]"
                            }
                          >
                            {formatVnd(r.referrerQualifying)}
                          </strong>{" "}
                          / {formatVnd(r.referrer_min_qualifying)}
                        </div>
                      )}
                      <div>
                        B:{" "}
                        <strong
                          className={
                            r.refereeQualifying >= r.referee_min_qualifying ? "text-[#047857]" : "text-[#b45309]"
                          }
                        >
                          {formatVnd(r.refereeQualifying)}
                        </strong>{" "}
                        / {formatVnd(r.referee_min_qualifying)}
                      </div>
                    </td>
                    <td className="p-3 align-top whitespace-nowrap font-bold text-[#17212f]">
                      <div className="text-[#047857]">
                        A (5%): +{formatVnd(r.commissionCompleted || 0)}
                        {(r.commissionPending || 0) > 0 && (
                          <span className="text-[11px] text-[#b45309] font-semibold">
                            {" "}
                            (+{formatVnd(r.commissionPending || 0)} chờ)
                          </span>
                        )}
                      </div>
                      {r.referrer_reward > 0 && (
                        <div className="text-[11px] text-[#64748b]">A (cố định): +{formatVnd(r.referrer_reward)}</div>
                      )}
                      <div>B (khóa): +{formatVnd(r.referee_reward)}</div>
                    </td>
                    <td className="p-3 align-top">
                      {reasons.length === 0 && !sameBank && r.fraud_status === "clean" ? (
                        <span className="inline-flex items-center gap-1 text-[#047857] font-semibold">
                          <CheckCircle size={14} weight="fill" /> Hợp lệ
                        </span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {reasons.map((code) => (
                            <span
                              key={code}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded"
                            >
                              <ShieldWarning size={13} weight="fill" />
                              {FRAUD_REASON_LABELS[code] || code}
                            </span>
                          ))}
                          {sameBank && !reasons.includes("same_bank_account") && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
                              <ShieldWarning size={13} weight="fill" /> Trùng STK ngân hàng A &amp; B
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="p-3 align-top whitespace-nowrap">
                      <div>{statusBadge(r.status)}</div>
                      <div className="text-[11px] text-[#64748b] mt-1">Tạo: {formatDateTime(r.created_at)}</div>
                      <div className="text-[11px] text-[#64748b]">Hạn: {formatDateTime(r.expires_at)}</div>
                    </td>
                    <td className="p-3 align-top text-right whitespace-nowrap">
                      {r.status === "locked" || r.status === "review_pending" ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void handleDecision(r.id, "approve")}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs disabled:opacity-50"
                          >
                            <CheckCircle size={14} weight="bold" /> Duyệt mở
                          </button>
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void handleDecision(r.id, "revoke")}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-xs disabled:opacity-50"
                          >
                            <XCircle size={14} weight="bold" /> Thu hồi
                          </button>
                        </div>
                      ) : (
                        <span className="text-[#94a3b8] text-[11px]">{r.decision_note || "Hoàn tất"}</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ============================================================================
 * 3. TAB SỔ CÁI TÀI CHÍNH (/admin -> Sổ cái) — Kiểm toán toàn bộ biến động tiền
 * ============================================================================ */
export function AdminLedgerTab({
  getHeaders,
  onToast,
  headerSlot,
}: {
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
  headerSlot?: React.ReactNode;
}) {
  const [entries, setEntries] = useState<WalletLedgerEntry[]>([]);
  const [reconciliation, setReconciliation] = useState<LedgerReconciliationRow[]>([]);
  const [summary, setSummary] = useState({
    totalEntries: 0,
    totalMatchedCount: 0,
    isTruncated: false,
    totalCashbackSettled: 0,
    totalReferralUnlocked: 0,
    totalReferralLockedNet: 0,
    totalWithdrawnNet: 0,
    mismatchedWallets: 0,
    openingBalanceWallets: 0,
  });
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [group, setGroup] = useState("all");
  const [entryType, setEntryType] = useState("all");
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showReconciliation, setShowReconciliation] = useState(false);
  const [onlyMismatchedRecon, setOnlyMismatchedRecon] = useState(false);
  const getHeadersRef = useRef(getHeaders);
  const onToastRef = useRef(onToast);
  useEffect(() => {
    getHeadersRef.current = getHeaders;
    onToastRef.current = onToast;
  });

  const loadLedger = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (group !== "all") qs.set("group", group);
      if (entryType !== "all") qs.set("entryType", entryType);
      if (query.trim()) qs.set("q", query.trim());
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      qs.set("limit", "300");

      const res = await fetch(`/api/admin/ledger?${qs.toString()}`, {
        headers: getHeadersRef.current(),
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setEntries(data.entries || []);
        setReconciliation(data.reconciliation || []);
        if (data.summary) {
          setSummary((prev) => ({ ...prev, ...data.summary }));
        }
        setWarning(data.warning || null);
      } else {
        onToastRef.current("⚠️ " + (data.error || "Không thể tải Sổ cái."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối khi tải Sổ cái.");
    } finally {
      setLoading(false);
    }
  }, [group, entryType, query, fromDate, toDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadLedger(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadLedger]);

  const exportCsv = () => {
    const header = [
      "Seq",
      "Thoi gian",
      "User Email",
      "Ma User",
      "Loai but toan",
      "Bien dong Kha dung",
      "Bien dong Cho duyet",
      "Bien dong Dang khoa",
      "Bien dong Da rut",
      "Kha dung sau GD",
      "Cho duyet sau GD",
      "Dang khoa sau GD",
      "Da rut sau GD",
      "Tham chieu",
      "Tac nhan",
      "Ghi chu",
    ];
    const csvRows = [
      header.map(escapeCsvCell).join(","),
      ...entries.map((e) =>
        [
          e.seq,
          e.created_at,
          e.user_email || "",
          e.user_ref_code || e.user_id,
          LEDGER_ENTRY_LABELS[e.entry_type] || e.entry_type,
          e.delta_balance,
          e.delta_pending,
          e.delta_locked,
          e.delta_withdrawn,
          e.balance_after,
          e.pending_after,
          e.locked_after,
          e.withdrawn_after,
          e.reference_id || "",
          `${e.actor_type}:${e.actor_id || ""}`,
          normalizeLedgerNote(e.note),
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dealhoan-so-cai-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`✓ Đã xuất ${entries.length} dòng Sổ cái ra file CSV!`);
  };

  const SHORT_ENTRY_LABELS: Record<string, string> = {
    cashback_pending: "Hoàn tiền chờ duyệt",
    cashback_settled: "Duyệt hoàn tiền",
    cashback_rejected: "Hủy đơn hoàn tiền",
    cashback_reverted: "Chuyển lại chờ duyệt",
    referral_locked: "Thưởng giới thiệu (khóa)",
    referral_unlocked: "Mở khóa thưởng GT",
    referral_revoked: "Thu hồi thưởng GT",
    referral_expired: "Hết hạn thưởng GT",
    withdrawal_requested: "Tạo lệnh rút tiền",
    withdrawal_completed: "Đã chuyển khoản rút tiền",
    withdrawal_rejected: "Hoàn trả lệnh rút",
    admin_adjustment: "Admin điều chỉnh số dư",
  };

  const isBoilerplateNote = (note?: string | null) => {
    const n = String(note || "").trim().toLowerCase();
    if (!n) return true;
    return (
      n.startsWith("đồng bộ từ riohub") ||
      n.startsWith("đồng bộ từ lazada") ||
      n.startsWith("đồng bộ từ báo cáo") ||
      n.startsWith("cập nhật tiền hoàn đơn hàng") ||
      n.startsWith("ghi nhận đơn hàng mới") ||
      n === "shopee đã hủy hoặc từ chối hoa hồng đơn hàng này"
    );
  };

  const normalizeLedgerNote = (note?: string | null): string => {
    return String(note || "")
      .trim()
      .replace(
        /^(Xác nhận đã chuyển khoản thành công\s+[\d.,]+đ)\s*:\s*Đã chuyển khoản Napas247 thành công$/i,
        "$1"
      );
  };

  const formatLedgerNote = (note?: string | null): string | null => {
    const normalized = normalizeLedgerNote(note);
    if (!normalized || isBoilerplateNote(normalized)) return null;
    return normalized;
  };

  const parseReferenceBadge = (refType?: string | null, refId?: string | null) => {
    const rawId = String(refId || "").trim();
    const colonIdx = rawId.indexOf(":");
    if (colonIdx > 0) {
      const plat = rawId.slice(0, colonIdx).trim();
      const code = rawId.slice(colonIdx + 1).trim();
      const shortCode = code.length > 22 ? `${code.slice(0, 18)}…` : code;
      const dotClass =
        plat === "TikTok Shop"
          ? "bg-stone-900"
          : plat === "Lazada"
          ? "bg-indigo-600"
          : plat === "ShopeeFood"
          ? "bg-rose-500"
          : "bg-orange-500";
      return { label: plat, code: shortCode, fullCode: code, dotClass };
    }
    if (refType === "withdrawal_request") {
      return {
        label: "Rút tiền",
        code: rawId.length > 12 ? `#${rawId.slice(0, 8)}` : rawId,
        fullCode: rawId,
        dotClass: "bg-blue-500",
      };
    }
    if (refType === "user_referral") {
      return {
        label: "Giới thiệu",
        code: rawId.length > 12 ? `#${rawId.slice(0, 8)}` : rawId,
        fullCode: rawId,
        dotClass: "bg-purple-500",
      };
    }
    if (!rawId) return null;
    return {
      label: refType === "admin_adjustment" ? "Điều chỉnh" : "Mã GD",
      code: rawId.length > 20 ? `${rawId.slice(0, 16)}…` : rawId,
      fullCode: rawId,
      dotClass: "bg-stone-400",
    };
  };

  const renderLedgerAmount = (e: (typeof entries)[number]) => {
    const rows: Array<{ amount: number; label: string; color: string }> = [];
    if (e.delta_balance !== 0) {
      rows.push({
        amount: e.delta_balance,
        label: "Khả dụng",
        color: e.delta_balance > 0 ? "text-emerald-600" : "text-red-600",
      });
    }
    if (e.delta_pending !== 0) {
      rows.push({
        amount: e.delta_pending,
        label: "Chờ duyệt",
        color: e.delta_pending > 0 ? "text-amber-600" : "text-stone-500",
      });
    }
    if (e.delta_locked !== 0) {
      rows.push({
        amount: e.delta_locked,
        label: "Đang khóa",
        color: e.delta_locked > 0 ? "text-orange-600" : "text-stone-500",
      });
    }
    if (e.delta_withdrawn !== 0 && e.delta_balance === 0) {
      rows.push({
        amount: e.delta_withdrawn,
        label: "Đã rút",
        color: "text-blue-600",
      });
    }
    if (rows.length === 0) {
      return <span className="text-stone-300">—</span>;
    }
    return (
      <div className="flex flex-col items-end gap-0.5">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-col items-end leading-tight">
            <span className={`text-[13px] font-bold tabular-nums whitespace-nowrap ${r.color}`}>
              {formatSignedVnd(r.amount)}
            </span>
            <span className="text-[10.5px] text-stone-400">{r.label}</span>
          </div>
        ))}
      </div>
    );
  };

  const hasActiveFilters = Boolean(query.trim() || group !== "all" || fromDate || toDate);

  return (
    <section className="flex flex-col gap-4">
      <div className={design.titleBar} style={{ marginBottom: 0 }}>
        <div className="flex items-center gap-3 flex-wrap">
          <h1>{headerSlot ? "Sổ cái & Tracking" : "Sổ cái tài chính"}</h1>
          {headerSlot}
        </div>
        <div className="admin-actions-area">
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => void loadLedger()}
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

      {warning && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
          <WarningCircle size={17} weight="fill" className="shrink-0 text-amber-600" />
          <span>{warning}</span>
        </div>
      )}

      {/* 4 THẺ TỔNG QUAN TỐI GIẢN */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-stone-200 bg-white">
          <span className="text-xs font-medium text-stone-500">Tổng giao dịch</span>
          <div className="text-xl font-extrabold text-stone-900 mt-1 tabular-nums">
            {summary.totalEntries}
            {summary.isTruncated && (
              <span className="text-xs font-medium text-stone-400 ml-1">/ {summary.totalMatchedCount}</span>
            )}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-stone-200 bg-white">
          <span className="text-xs font-medium text-stone-500">Hoàn tiền đã duyệt</span>
          <div className="text-xl font-extrabold text-emerald-600 mt-1 tabular-nums">
            {formatVnd(summary.totalCashbackSettled)}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-stone-200 bg-white">
          <span className="text-xs font-medium text-stone-500">Thưởng GT mở khóa</span>
          <div className="text-xl font-extrabold text-stone-900 mt-1 tabular-nums">
            {formatVnd(summary.totalReferralUnlocked)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowReconciliation((v) => !v)}
          className="p-4 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Đối soát ví</span>
            <span className="text-[11px] font-medium text-stone-400">
              {showReconciliation ? "Ẩn" : "Chi tiết →"}
            </span>
          </div>
          <div
            className={`text-xl font-extrabold mt-1 ${
              summary.mismatchedWallets === 0 ? "text-emerald-600" : "text-amber-600"
            }`}
          >
            {summary.mismatchedWallets === 0 ? "Khớp 100%" : `${summary.mismatchedWallets} ví lệch`}
          </div>
        </button>
      </div>

      {showReconciliation && (
        <div className="bg-white border border-stone-200 rounded-xl p-4 overflow-x-auto">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div>
              <h3 className="text-sm font-bold text-stone-900 m-0">
                Đối soát Sổ cái ↔ Số dư ví
              </h3>
              <span className="text-xs text-stone-500">
                Đầu kỳ: {summary.openingBalanceWallets} ví · Lệch: {summary.mismatchedWallets} ví
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMismatchedRecon}
                onChange={(e) => setOnlyMismatchedRecon(e.target.checked)}
                className="w-4 h-4 accent-[#ee4c23]"
              />
              <span>Chỉ xem ví lệch</span>
            </label>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-stone-50 border-b border-stone-200 text-stone-500">
                <th className="p-2.5 font-semibold">Người dùng</th>
                <th className="p-2.5 font-semibold text-right">Khả dụng (Ví / Sổ)</th>
                <th className="p-2.5 font-semibold text-right">Chờ duyệt (Ví / Sổ)</th>
                <th className="p-2.5 font-semibold text-right">Khóa (Ví / Sổ)</th>
                <th className="p-2.5 font-semibold text-right">Đã rút (Ví / Sổ)</th>
                <th className="p-2.5 font-semibold text-center">Kết quả</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const visibleRecon = onlyMismatchedRecon
                  ? reconciliation.filter(
                      (r) =>
                        r.diff_balance !== 0 ||
                        r.diff_pending !== 0 ||
                        r.diff_locked !== 0 ||
                        r.diff_withdrawn !== 0
                    )
                  : reconciliation;
                if (visibleRecon.length === 0) {
                  return (
                    <tr>
                      <td colSpan={6} className="p-4 text-center text-stone-500">
                        {onlyMismatchedRecon
                          ? "Không có ví nào bị chênh lệch."
                          : "Chưa có dữ liệu đối soát."}
                      </td>
                    </tr>
                  );
                }
                return visibleRecon.map((r) => {
                  const ok =
                    r.diff_balance === 0 &&
                    r.diff_pending === 0 &&
                    r.diff_locked === 0 &&
                    r.diff_withdrawn === 0;
                  const diffParts: string[] = [];
                  if (r.diff_balance !== 0) diffParts.push(`Khả dụng ${formatSignedVnd(r.diff_balance)}`);
                  if (r.diff_pending !== 0) diffParts.push(`Chờ ${formatSignedVnd(r.diff_pending)}`);
                  if (r.diff_locked !== 0) diffParts.push(`Khóa ${formatSignedVnd(r.diff_locked)}`);
                  if (r.diff_withdrawn !== 0) diffParts.push(`Rút ${formatSignedVnd(r.diff_withdrawn)}`);
                  return (
                    <tr key={r.user_id} className="border-b border-stone-100">
                      <td className="p-2.5">
                        <div className="font-semibold text-stone-900">{r.user_name}</div>
                        <div className="text-[11px] text-stone-500">{r.user_email}</div>
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums">
                        {formatVnd(r.wallet_balance)} / {formatVnd(r.ledger_balance)}
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums">
                        {formatVnd(r.wallet_pending)} / {formatVnd(r.ledger_pending)}
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums">
                        {formatVnd(r.wallet_locked)} / {formatVnd(r.ledger_locked)}
                      </td>
                      <td className="p-2.5 text-right font-mono tabular-nums">
                        {formatVnd(r.wallet_withdrawn)} / {formatVnd(r.ledger_withdrawn)}
                      </td>
                      <td className="p-2.5 text-center">
                        {ok ? (
                          <span className="text-emerald-600 font-semibold">✓ Khớp</span>
                        ) : r.ledger_entries === 0 ? (
                          <span className="text-stone-400">Đầu kỳ</span>
                        ) : (
                          <span className="text-amber-600 font-semibold">
                            Lệch ({diffParts.join(", ")})
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      )}

      {/* BỘ LỌC TỐI GIẢN */}
      <div className="bg-white border border-stone-200 rounded-xl p-3 flex flex-wrap gap-2.5 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tên, email, mã đơn..."
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-stone-200 bg-stone-50/50 text-xs outline-none focus:bg-white focus:border-[#ee4c23]"
          />
        </div>
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setEntryType("all");
          }}
          className="h-9 px-3 rounded-lg border border-stone-200 text-xs font-medium text-stone-700 bg-white outline-none focus:border-[#ee4c23]"
        >
          <option value="all">Tất cả giao dịch</option>
          <option value="cashback">Hoàn tiền đơn hàng</option>
          <option value="referral">Thưởng giới thiệu</option>
          <option value="withdrawal">Rút tiền</option>
          <option value="admin">Admin điều chỉnh</option>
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
              setGroup("all");
              setEntryType("all");
              setFromDate("");
              setToDate("");
            }}
            className="h-9 px-3 rounded-lg border border-stone-200 bg-stone-50 hover:bg-stone-100 text-xs font-medium text-stone-600 cursor-pointer"
          >
            Đặt lại
          </button>
        )}
      </div>

      {/* BẢNG SỔ CÁI 5 CỘT TỐI GIẢN */}
      <div className="bg-white border border-stone-200 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-stone-50/80 border-b border-stone-200 text-stone-500">
              <th className="py-3 px-4 font-semibold whitespace-nowrap">Thời gian</th>
              <th className="py-3 px-4 font-semibold">Người dùng</th>
              <th className="py-3 px-4 font-semibold">Nội dung</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Số tiền</th>
              <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Số dư ví</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-stone-400">
                  Đang tải…
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-stone-400">
                  Không có giao dịch nào.
                </td>
              </tr>
            ) : (
              entries.map((e) => {
                const refBadge = parseReferenceBadge(e.reference_type, e.reference_id);
                const actionLabel =
                  SHORT_ENTRY_LABELS[e.entry_type] || LEDGER_ENTRY_LABELS[e.entry_type] || e.entry_type;
                const cleanNote = formatLedgerNote(e.note);
                const formatted = formatDateTime(e.created_at);
                const [timePart, datePart] = formatted.split(" ");

                return (
                  <tr key={e.id} className="border-b border-stone-100 last:border-b-0 hover:bg-stone-50/60 transition-colors">
                    <td className="py-3.5 px-4 align-top whitespace-nowrap tabular-nums" title={`#${e.seq}`}>
                      <div className="font-semibold text-stone-800">{timePart || formatted}</div>
                      {datePart && <div className="text-[11px] text-stone-400 mt-0.5">{datePart}</div>}
                    </td>
                    <td className="py-3.5 px-4 align-top">
                      <div className="font-semibold text-stone-900 text-[13px] leading-snug">{e.user_name}</div>
                      <div className="text-[11px] text-stone-400 mt-0.5">{e.user_email}</div>
                    </td>
                    <td className="py-3.5 px-4 align-top max-w-[360px]">
                      <div className="font-semibold text-stone-900 text-[13px] leading-snug">{actionLabel}</div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11px] text-stone-500">
                        {refBadge && (
                          <span className="inline-flex items-center gap-1 font-medium text-stone-600" title={refBadge.fullCode}>
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${refBadge.dotClass}`} />
                            <span>{refBadge.label}</span>
                            <span className="font-mono text-stone-400">{refBadge.code}</span>
                          </span>
                        )}
                      </div>
                      {cleanNote && (
                        <div className="text-[11px] text-stone-500 mt-1 leading-snug line-clamp-1" title={cleanNote}>
                          {cleanNote}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 align-top text-right">
                      {renderLedgerAmount(e)}
                    </td>
                    <td className="py-3.5 px-4 align-top text-right whitespace-nowrap tabular-nums">
                      <div className="text-[13px] font-semibold text-stone-900">{formatVnd(e.balance_after)}</div>
                      {(e.pending_after > 0 || e.locked_after > 0) && (
                        <div className="text-[11px] text-stone-400 mt-0.5">
                          {e.pending_after > 0 ? `Chờ ${formatVnd(e.pending_after)}` : ""}
                          {e.pending_after > 0 && e.locked_after > 0 ? " · " : ""}
                          {e.locked_after > 0 ? `Khóa ${formatVnd(e.locked_after)}` : ""}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
