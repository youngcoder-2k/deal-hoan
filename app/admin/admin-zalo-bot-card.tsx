"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowSquareOut,
  CaretDown,
  CaretUp,
  ChatCircleDots,
  CheckCircle,
  Copy,
  FloppyDisk,
  Link as LinkIcon,
  MagnifyingGlass,
  PaperPlaneTilt,
  PlugsConnected,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import type { FacebookVoucherLink } from "@/lib/social/facebook-autopost";
import type { PublicZaloBotSettings } from "@/lib/social/zalo-bot";

const HOUR_PRESETS = [
  { hour: 8, saleLabel: "9H" },
  { hour: 11, saleLabel: "12H" },
  { hour: 14, saleLabel: "15H" },
  { hour: 17, saleLabel: "18H" },
  { hour: 19, saleLabel: "20H" },
  { hour: 22, saleLabel: "0H" },
] as const;

const COOLDOWN_OPTIONS = [15, 30, 60] as const;

function formatShortTime(iso?: string | null) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatModeLabel(mode: "schedule" | "live" | "manual") {
  if (mode === "schedule") return "Theo lịch";
  if (mode === "live") return "Báo nóng";
  return "Gửi tay";
}

export default function AdminZaloBotCard({
  getHeaders,
  onToast,
}: {
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
}) {
  const [settings, setSettings] = useState<PublicZaloBotSettings | null>(null);
  const [webhookUrl, setWebhookUrl] = useState("https://www.dealhoan.com/api/webhooks/zalo-bot");
  const [tokenInput, setTokenInput] = useState("");
  const [preview, setPreview] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [togglingWebhook, setTogglingWebhook] = useState(false);
  const [sending, setSending] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const nextLinkSeqRef = useRef(1);
  const getHeadersRef = useRef(getHeaders);
  const onToastRef = useRef(onToast);

  useEffect(() => {
    getHeadersRef.current = getHeaders;
    onToastRef.current = onToast;
  });

  useEffect(() => {
    let active = true;
    fetch("/api/admin/zalo-bot", {
      headers: getHeadersRef.current(),
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.success || !data.zalo) return;
        setSettings(data.zalo);
        if (data.webhookUrl) setWebhookUrl(data.webhookUrl);
        if (typeof data.preview === "string") setPreview(data.preview);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const buildDraftPayload = (override?: Partial<PublicZaloBotSettings>) => {
    if (!settings) return {};
    const merged = { ...settings, ...override };
    return {
      enabled: merged.enabled,
      botName: merged.botName,
      botInviteUrl: merged.botInviteUrl,
      groupUrl: merged.groupUrl,
      chatId: merged.chatId,
      webhookSecret: merged.webhookSecret,
      ...(tokenInput.trim() ? { botToken: tokenInput.trim() } : {}),
      scheduleHours: merged.scheduleHours,
      enableLiveAlerts: merged.enableLiveAlerts,
      liveAlertCooldownMinutes: merged.liveAlertCooldownMinutes,
      includeLiveVouchers: merged.includeLiveVouchers,
      includePhoto: merged.includePhoto,
      links: merged.links,
      dealhoanUrl: merged.dealhoanUrl,
    };
  };

  const refreshPreview = async (nextDraft?: Partial<PublicZaloBotSettings>) => {
    try {
      const res = await fetch("/api/admin/zalo-bot", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action: "preview", settings: buildDraftPayload(nextDraft) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data.preview === "string") {
        setPreview(data.preview);
      }
    } catch {}
  };

  const updateLocal = (patch: Partial<PublicZaloBotSettings>, shouldPreview = false) => {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    if (shouldPreview) {
      void refreshPreview(patch);
    }
  };

  const callAction = async (
    action: "save" | "verify" | "setup_webhook" | "delete_webhook" | "discover_chats" | "send_now",
    setBusy: (v: boolean) => void
  ) => {
    if (!settings) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/zalo-bot", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action, settings: buildDraftPayload() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.zalo) setSettings(data.zalo);
        if (data.webhookUrl) setWebhookUrl(data.webhookUrl);
        if (typeof data.preview === "string") setPreview(data.preview);
        if (action !== "discover_chats") setTokenInput("");
        onToastRef.current("✓ " + (data.message || "Thành công!"));
      } else {
        if (data.zalo) setSettings(data.zalo);
        onToastRef.current("⚠️ " + (data.error || "Thao tác thất bại."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối máy chủ.");
    } finally {
      setBusy(false);
    }
  };

  const toggleHour = (hour: number) => {
    if (!settings) return;
    const exists = settings.scheduleHours.includes(hour);
    const next = exists
      ? settings.scheduleHours.filter((h) => h !== hour)
      : [...settings.scheduleHours, hour].sort((a, b) => a - b);
    if (next.length === 0) return;
    updateLocal({ scheduleHours: next });
  };

  const handleAddLink = () => {
    if (!settings) return;
    const url = newUrl.trim();
    if (!/^https:\/\//i.test(url)) {
      onToastRef.current("⚠️ Link phải bắt đầu bằng https://");
      return;
    }
    const seq = nextLinkSeqRef.current++;
    const nextLink: FacebookVoucherLink = {
      id: `zalo-custom-${seq}`,
      label: newLabel.trim() || `Link ${settings.links.length + 1}`,
      url,
      enabled: true,
    };
    updateLocal({ links: [...settings.links, nextLink] }, true);
    setNewLabel("");
    setNewUrl("");
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToastRef.current(`✓ Đã copy ${label}`);
    } catch {
      onToastRef.current("⚠️ Không copy được.");
    }
  };

  if (loading || !settings) {
    return (
      <div className="bg-white border border-[#dfe5ed] rounded-xl px-5 py-4 mb-6 text-xs text-[#64748b]">
        Đang tải cấu hình Zalo Bot…
      </div>
    );
  }

  const hasToken = settings.hasBotToken || Boolean(tokenInput.trim());
  const isReady = Boolean(hasToken && settings.chatId.trim());
  const enabledLinksCount = settings.links.filter((l) => l.enabled).length;

  return (
    <div className="bg-white border border-[#dfe5ed] rounded-xl px-5 py-4 mb-6">
      {/* Header gọn 1 hàng */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <ChatCircleDots size={19} weight="fill" className="text-[#0068ff] shrink-0" />
          <h2 className="text-sm font-bold text-[#17212f] m-0">Tự báo mã Zalo Bot</h2>
          {isReady ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle size={12} weight="fill" />
              {settings.botName || "Bot Deal Hoàn"}
            </span>
          ) : hasToken ? (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
              Chưa có ID nhóm
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-[#64748b]">
              Chưa nối Bot
            </span>
          )}
          {settings.webhookConfigured && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#0068ff] border border-blue-200">
              Webhook ON
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-[#dfe5ed] bg-[#f8fafc]">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => updateLocal({ enabled: e.target.checked })}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span
              className={`text-xs font-bold ${
                settings.enabled ? "text-[#047857]" : "text-[#64748b]"
              }`}
            >
              {settings.enabled ? "Đang bật" : "Đang tắt"}
            </span>
          </label>

          <button
            type="button"
            disabled={sending || !isReady}
            onClick={() => void callAction("send_now", setSending)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0068ff] hover:bg-[#0054d1] text-white text-xs font-bold border-0 cursor-pointer disabled:opacity-45"
          >
            <PaperPlaneTilt size={13} weight="bold" />
            <span>{sending ? "Đang gửi…" : "Gửi thử"}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void callAction("save", setSaving)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ee4c23] hover:bg-[#d9401c] text-white text-xs font-bold border-0 cursor-pointer disabled:opacity-60"
          >
            <FloppyDisk size={13} weight="bold" />
            <span>{saving ? "Đang lưu…" : "Lưu"}</span>
          </button>
        </div>
      </div>

      {/* Hàng 1: Bot Token + Group Chat ID + Dò ID nhóm + Webhook */}
      <div className="flex flex-wrap items-center gap-2 mb-2.5">
        <input
          type="password"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder={
            settings.hasBotToken
              ? `Bot Token đã lưu (${settings.tokenMasked}) — dán mới để đổi`
              : "Dán Bot Token từ Zalo Bot Creator"
          }
          className="h-9 px-3 rounded-lg border border-[#cbd5e1] text-xs bg-white outline-none focus:border-[#0068ff] flex-1 min-w-[200px]"
        />
        <button
          type="button"
          disabled={verifying || !hasToken}
          onClick={() => void callAction("verify", setVerifying)}
          className="h-9 px-3 rounded-lg bg-stone-100 hover:bg-stone-200 text-[#17212f] text-xs font-bold inline-flex items-center gap-1.5 border border-[#dfe5ed] cursor-pointer disabled:opacity-50 shrink-0"
        >
          <PlugsConnected size={14} weight="bold" />
          <span>{verifying ? "Đang kiểm…" : "Kiểm tra"}</span>
        </button>

        <input
          type="text"
          value={settings.chatId}
          onChange={(e) => updateLocal({ chatId: e.target.value })}
          placeholder="Group Chat ID (bấm Dò ID nhóm)"
          className="h-9 px-3 rounded-lg border border-[#cbd5e1] text-xs bg-white outline-none focus:border-[#0068ff] w-full sm:w-52 font-mono"
        />
        <button
          type="button"
          disabled={discovering || !hasToken}
          onClick={() => void callAction("discover_chats", setDiscovering)}
          title="Nhắn @Bot Deal Hoàn 1 câu trong nhóm Zalo rồi bấm nút này để lấy ID nhóm tự động"
          className="h-9 px-3 rounded-lg bg-blue-50 hover:bg-blue-100 text-[#0068ff] text-xs font-bold inline-flex items-center gap-1.5 border border-blue-200 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <MagnifyingGlass size={14} weight="bold" />
          <span>{discovering ? "Đang dò…" : "Dò ID nhóm"}</span>
        </button>

        <button
          type="button"
          disabled={togglingWebhook || !hasToken}
          onClick={() =>
            void callAction(
              settings.webhookConfigured ? "delete_webhook" : "setup_webhook",
              setTogglingWebhook
            )
          }
          title={
            settings.webhookConfigured
              ? "Gỡ Webhook nếu muốn dùng lại chế độ Dò trực tiếp (getUpdates)"
              : "Tự động đăng ký Webhook URL với Zalo để bắt ID nhóm & trả lời lệnh /ma"
          }
          className="h-9 px-3 rounded-lg bg-white hover:bg-stone-50 text-[#334155] text-xs font-semibold inline-flex items-center gap-1.5 border border-[#cbd5e1] cursor-pointer disabled:opacity-50 shrink-0"
        >
          <LinkIcon size={13} weight="bold" />
          <span>
            {togglingWebhook
              ? "Đang xử lý…"
              : settings.webhookConfigured
                ? "Gỡ Webhook"
                : "Gắn Webhook"}
          </span>
        </button>
      </div>

      {/* Chọn nhanh Chat ID đã dò được */}
      {settings.knownChats.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          <span className="text-[11px] font-semibold text-[#64748b]">Nhóm đã thấy:</span>
          {settings.knownChats.slice(0, 5).map((chat) => {
            const selected = settings.chatId === chat.id;
            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => updateLocal({ chatId: chat.id })}
                title={chat.lastText ? `Tin gần nhất: ${chat.lastText}` : chat.id}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] border cursor-pointer ${
                  selected
                    ? "bg-[#0068ff] text-white border-[#0068ff] font-bold"
                    : "bg-[#f8fafc] text-[#334155] border-[#dfe5ed] hover:border-[#0068ff]"
                }`}
              >
                <span className="font-bold">
                  {chat.chatType === "GROUP" ? "Nhóm" : "Riêng"}
                </span>
                <span className="font-mono">{chat.id.slice(0, 14)}</span>
                {chat.lastSender && (
                  <span className={selected ? "text-blue-100" : "text-[#64748b]"}>
                    · {chat.lastSender}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Hàng 2: Lịch giờ gửi + Báo nóng mã mới */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-y border-[#eef2f6]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="text-xs font-semibold text-[#64748b]"
            title="Tự gửi trước khung sale ~40 phút (phút :20)"
          >
            Giờ báo:
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {HOUR_PRESETS.map(({ hour, saleLabel }) => {
              const active = settings.scheduleHours.includes(hour);
              return (
                <button
                  key={hour}
                  type="button"
                  onClick={() => toggleHour(hour)}
                  title={`Tự báo lúc ${String(hour).padStart(2, "0")}:20 trước khung ${saleLabel}`}
                  className={`px-2 py-1 rounded-md text-xs font-bold border cursor-pointer transition-colors ${
                    active
                      ? "bg-[#17212f] text-white border-[#17212f]"
                      : "bg-white text-[#64748b] border-[#dfe5ed] hover:text-[#17212f]"
                  }`}
                >
                  <span>{hour}h</span>
                  <span
                    className={`ml-0.5 text-[10px] font-semibold ${
                      active ? "text-amber-300" : "text-[#94a3b8]"
                    }`}
                  >
                    →{saleLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] cursor-pointer"
            title="Tự báo ngay khi hệ thống đồng bộ được mã mới (im lặng từ 23:35–07:55 để không làm phiền ban đêm)"
          >
            <input
              type="checkbox"
              checked={settings.enableLiveAlerts}
              onChange={(e) => updateLocal({ enableLiveAlerts: e.target.checked })}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span>Báo nóng mã mới</span>
          </label>

          {settings.enableLiveAlerts && (
            <select
              value={settings.liveAlertCooldownMinutes}
              onChange={(e) =>
                updateLocal({ liveAlertCooldownMinutes: Number(e.target.value) || 30 })
              }
              aria-label="Khoảng cách chống spam"
              className="h-7 px-2 rounded-md border border-[#cbd5e1] text-[11px] font-semibold text-[#334155] bg-white outline-none"
            >
              {COOLDOWN_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  Cách nhau {m}p
                </option>
              ))}
            </select>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.includeLiveVouchers}
              onChange={(e) => updateLocal({ includeLiveVouchers: e.target.checked }, true)}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span>Kèm mã hot</span>
          </label>

          <label
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] cursor-pointer"
            title="Tự động đính kèm ảnh từ mã mới đồng bộ qua API sendPhoto"
          >
            <input
              type="checkbox"
              checked={settings.includePhoto !== false}
              onChange={(e) => updateLocal({ includePhoto: e.target.checked })}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span>Kèm ảnh</span>
          </label>
        </div>
      </div>

      {/* Hàng 3: Link nhanh nhóm & mở rộng Webhook / Link / Xem trước */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {settings.botInviteUrl && (
            <a
              href={settings.botInviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#0068ff] hover:underline"
            >
              Mời Bot vào nhóm <ArrowSquareOut size={12} />
            </a>
          )}
          {settings.groupUrl && (
            <a
              href={settings.groupUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#475569] hover:text-[#17212f] hover:underline"
            >
              Mở nhóm Zalo <ArrowSquareOut size={12} />
            </a>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            const next = !showDetails;
            setShowDetails(next);
            if (next) void refreshPreview();
          }}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#475569] hover:text-[#17212f] bg-transparent border-0 cursor-pointer px-2 py-1 rounded-md hover:bg-stone-100"
        >
          <span>Webhook, Link ({enabledLinksCount}) &amp; Xem trước</span>
          {showDetails ? <CaretUp size={13} weight="bold" /> : <CaretDown size={13} weight="bold" />}
        </button>
      </div>

      {/* Chi tiết mở rộng */}
      {showDetails && (
        <div className="mt-3 pt-3 border-t border-dashed border-[#e2e8f0] space-y-3">
          {/* Thông tin Webhook (dùng nếu muốn dán tay vào app Zalo Bot Creator) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#f8fafc] border border-[#e2e8f0]">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase text-[#64748b]">Webhook URL</div>
                <div className="text-[11px] font-mono text-[#17212f] truncate">{webhookUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => void copyText(webhookUrl, "Webhook URL")}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0068ff] hover:underline bg-transparent border-0 cursor-pointer shrink-0"
              >
                <Copy size={12} /> Copy
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#f8fafc] border border-[#e2e8f0]">
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase text-[#64748b]">Secret Token</div>
                <div className="text-[11px] font-mono text-[#17212f] truncate">
                  {settings.webhookSecret}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void copyText(settings.webhookSecret, "Secret Token")}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0068ff] hover:underline bg-transparent border-0 cursor-pointer shrink-0"
              >
                <Copy size={12} /> Copy
              </button>
            </div>
          </div>

          {/* Danh sách link */}
          <div className="space-y-1.5">
            {settings.links.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap sm:flex-nowrap items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#f8fafc] border border-[#e2e8f0]"
              >
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={() =>
                    updateLocal(
                      {
                        links: settings.links.map((l) =>
                          l.id === item.id ? { ...l, enabled: !l.enabled } : l
                        ),
                      },
                      true
                    )
                  }
                  className="w-3.5 h-3.5 accent-[#ee4c23] shrink-0"
                />
                <input
                  type="text"
                  value={item.label}
                  onChange={(e) =>
                    updateLocal({
                      links: settings.links.map((l) =>
                        l.id === item.id ? { ...l, label: e.target.value } : l
                      ),
                    })
                  }
                  className="bg-transparent text-xs font-semibold text-[#17212f] border-0 outline-none w-44 shrink-0"
                />
                <input
                  type="url"
                  value={item.url}
                  onChange={(e) =>
                    updateLocal({
                      links: settings.links.map((l) =>
                        l.id === item.id ? { ...l, url: e.target.value } : l
                      ),
                    })
                  }
                  className="bg-transparent text-xs font-mono text-[#64748b] border-0 outline-none flex-1 min-w-[160px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateLocal(
                      { links: settings.links.filter((l) => l.id !== item.id) },
                      true
                    )
                  }
                  className="p-1 text-red-500 hover:text-red-700 bg-transparent border-0 cursor-pointer shrink-0"
                  aria-label="Xóa link"
                >
                  <Trash size={13} weight="bold" />
                </button>
              </div>
            ))}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Tên mục..."
                className="h-8 px-2.5 rounded-lg border border-[#cbd5e1] text-xs w-40 outline-none focus:border-[#0068ff]"
              />
              <input
                type="url"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://s.shopee.vn/..."
                className="h-8 px-2.5 rounded-lg border border-[#cbd5e1] text-xs flex-1 min-w-[180px] outline-none focus:border-[#0068ff]"
              />
              <button
                type="button"
                onClick={handleAddLink}
                className="h-8 px-2.5 rounded-lg bg-[#17212f] text-white text-xs font-bold inline-flex items-center gap-1 border-0 cursor-pointer"
              >
                <Plus size={12} weight="bold" />
                <span>Thêm</span>
              </button>
            </div>
          </div>

          {/* Xem trước tin nhắn */}
          <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-[11px] font-bold text-[#475569]">
                Xem trước tin gửi nhóm Zalo
              </span>
              <button
                type="button"
                onClick={() => void copyText(preview, "nội dung tin Zalo")}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] hover:text-[#17212f] bg-transparent border-0 cursor-pointer p-0"
              >
                <Copy size={12} /> Copy
              </button>
            </div>
            <pre className="m-0 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#334155] max-h-48 overflow-y-auto">
              {preview}
            </pre>
          </div>
        </div>
      )}

      {/* Lịch sử gần nhất */}
      {settings.history.length > 0 && (
        <div className="mt-3 pt-2.5 border-t border-[#eef2f6] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748b]">
          {settings.history.slice(0, 3).map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  item.status === "success" ? "bg-emerald-500" : "bg-red-500"
                }`}
              />
              <span>{formatShortTime(item.sentAt)}</span>
              <span className="font-semibold text-[#475569]">{formatModeLabel(item.mode)}</span>
              {item.status !== "success" && (
                <span className="text-red-600 truncate max-w-[180px]" title={item.error || ""}>
                  {item.error || "Lỗi"}
                </span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
