"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowSquareOut,
  CaretDown,
  CaretUp,
  CheckCircle,
  Copy,
  FacebookLogo,
  FloppyDisk,
  Image as ImageIcon,
  PaperPlaneTilt,
  PlugsConnected,
  Plus,
  Sparkle,
  Trash,
  X,
} from "@phosphor-icons/react";
import type {
  FacebookLinkPlacement,
  FacebookVoucherLink,
  PublicFacebookAutoPostSettings,
} from "@/lib/social/facebook-autopost";

const HOUR_PRESETS = [
  { hour: 8, saleLabel: "9H" },
  { hour: 11, saleLabel: "12H" },
  { hour: 14, saleLabel: "15H" },
  { hour: 17, saleLabel: "18H" },
  { hour: 19, saleLabel: "20H" },
  { hour: 22, saleLabel: "0H" },
] as const;

interface PreviewPayload {
  caption: string;
  firstComment: string;
}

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

export default function AdminFacebookAutoPostCard({
  getHeaders,
  onToast,
}: {
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
}) {
  const [settings, setSettings] = useState<PublicFacebookAutoPostSettings | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [preview, setPreview] = useState<PreviewPayload>({ caption: "", firstComment: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [posting, setPosting] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [previewSource, setPreviewSource] = useState<"ai" | "template" | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nextLinkSeqRef = useRef(1);
  const getHeadersRef = useRef(getHeaders);
  const onToastRef = useRef(onToast);

  useEffect(() => {
    getHeadersRef.current = getHeaders;
    onToastRef.current = onToast;
  });

  useEffect(() => {
    let active = true;
    fetch("/api/admin/facebook", {
      headers: getHeadersRef.current(),
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.success || !data.facebook) return;
        setSettings(data.facebook);
        if (data.preview) setPreview(data.preview);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const buildDraftPayload = (override?: Partial<PublicFacebookAutoPostSettings>) => {
    if (!settings) return {};
    const merged = { ...settings, ...override };
    return {
      enabled: merged.enabled,
      pageId: merged.pageId,
      pageName: merged.pageName,
      ...(tokenInput.trim() ? { accessToken: tokenInput.trim() } : {}),
      scheduleHours: merged.scheduleHours,
      linkPlacement: merged.linkPlacement,
      links: merged.links,
      imageUrls: merged.imageUrls,
      includeLiveVouchers: merged.includeLiveVouchers,
      useLiveVoucherImage: merged.useLiveVoucherImage,
      useAiCopy: merged.useAiCopy,
      dealhoanUrl: merged.dealhoanUrl,
    };
  };

  const refreshPreview = async (nextDraft?: Partial<PublicFacebookAutoPostSettings>) => {
    try {
      const res = await fetch("/api/admin/facebook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action: "preview", settings: buildDraftPayload(nextDraft) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.preview) {
        setPreview(data.preview);
        setPreviewSource("template");
      }
    } catch {}
  };

  const handleGenerateAiPreview = async () => {
    if (!settings) return;
    setGeneratingAi(true);
    try {
      const res = await fetch("/api/admin/facebook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action: "generate_ai", settings: buildDraftPayload() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.preview) {
        setPreview(data.preview);
        setPreviewSource(data.generatedBy === "ai" ? "ai" : "template");
        onToastRef.current(
          data.generatedBy === "ai"
            ? "✨ AI đã viết phiên bản mới!"
            : "✓ Đã đổi mẫu mới (chưa gọi được AI key)"
        );
      } else {
        onToastRef.current("⚠️ " + (data.error || "Không tạo được nội dung."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối AI.");
    } finally {
      setGeneratingAi(false);
    }
  };

  const updateLocal = (patch: Partial<PublicFacebookAutoPostSettings>, shouldPreview = false) => {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    if (shouldPreview) {
      void refreshPreview(patch);
    }
  };

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/facebook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action: "save", settings: buildDraftPayload() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.facebook) setSettings(data.facebook);
        if (data.preview) setPreview(data.preview);
        setTokenInput("");
        onToastRef.current("✓ " + (data.message || "Đã lưu cấu hình Facebook."));
      } else {
        onToastRef.current("⚠️ " + (data.error || "Lưu thất bại."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối.");
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    if (!settings) return;
    setVerifying(true);
    try {
      const res = await fetch("/api/admin/facebook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action: "verify", settings: buildDraftPayload() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.facebook) setSettings(data.facebook);
        if (data.preview) setPreview(data.preview);
        setTokenInput("");
        onToastRef.current("✓ " + (data.message || "Kết nối Page thành công!"));
      } else {
        onToastRef.current("⚠️ " + (data.error || "Sai Page ID hoặc Token."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối Facebook.");
    } finally {
      setVerifying(false);
    }
  };

  const handlePostNow = async () => {
    if (!settings) return;
    if (!settings.pageId || (!settings.hasAccessToken && !tokenInput.trim())) {
      onToastRef.current("⚠️ Nhập Page ID và Page Access Token trước.");
      return;
    }
    setPosting(true);
    try {
      const res = await fetch("/api/admin/facebook", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeadersRef.current() },
        body: JSON.stringify({ action: "post_now", settings: buildDraftPayload() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.facebook) setSettings(data.facebook);
        if (data.preview) setPreview(data.preview);
        setTokenInput("");
        onToastRef.current("✓ " + (data.message || "Đã đăng bài lên Facebook!"));
      } else {
        if (data.facebook) setSettings(data.facebook);
        onToastRef.current("⚠️ " + (data.error || "Đăng bài thất bại."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi kết nối khi đăng bài.");
    } finally {
      setPosting(false);
    }
  };

  const handleUploadImage = async (file: File | null) => {
    if (!file || !settings) return;
    if (settings.imageUrls.length >= 4) {
      onToastRef.current("⚠️ Tối đa 4 ảnh mỗi bài.");
      return;
    }
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/facebook/upload", {
        method: "POST",
        headers: { ...getHeadersRef.current() },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.url) {
        updateLocal({ imageUrls: [...settings.imageUrls, data.url] });
        onToastRef.current("✓ Đã tải ảnh lên — bấm Lưu để áp dụng.");
      } else {
        onToastRef.current("⚠️ " + (data.error || "Tải ảnh thất bại."));
      }
    } catch {
      onToastRef.current("⚠️ Lỗi tải ảnh.");
    } finally {
      setUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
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
      id: `fb-custom-${seq}`,
      label: newLabel.trim() || `Link ${settings.links.length + 1}`,
      url,
      enabled: true,
    };
    const nextLinks = [...settings.links, nextLink];
    updateLocal({ links: nextLinks }, true);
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
        Đang tải cấu hình Facebook…
      </div>
    );
  }

  const isConnected = Boolean(settings.pageId && settings.hasAccessToken);
  const enabledLinksCount = settings.links.filter((l) => l.enabled).length;

  return (
    <div className="bg-white border border-[#dfe5ed] rounded-xl px-5 py-4 mb-6">
      {/* Header gọn 1 hàng */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <FacebookLogo size={19} weight="fill" className="text-[#1877f2] shrink-0" />
          <h2 className="text-sm font-bold text-[#17212f] m-0">Tự đăng Facebook</h2>
          {isConnected ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <CheckCircle size={12} weight="fill" />
              {settings.pageName || settings.pageId}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-[#64748b]">
              Chưa nối Page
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
            <span className={`text-xs font-bold ${settings.enabled ? "text-[#047857]" : "text-[#64748b]"}`}>
              {settings.enabled ? "Đang bật" : "Đang tắt"}
            </span>
          </label>

          <button
            type="button"
            disabled={posting || !isConnected && !tokenInput.trim()}
            onClick={() => void handlePostNow()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1877f2] hover:bg-[#1465d0] text-white text-xs font-bold border-0 cursor-pointer disabled:opacity-45"
          >
            <PaperPlaneTilt size={13} weight="bold" />
            <span>{posting ? "Đang đăng…" : "Đăng ngay"}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ee4c23] hover:bg-[#d9401c] text-white text-xs font-bold border-0 cursor-pointer disabled:opacity-60"
          >
            <FloppyDisk size={13} weight="bold" />
            <span>{saving ? "Đang lưu…" : "Lưu"}</span>
          </button>
        </div>
      </div>

      {/* Hàng 1: Kết nối Page ID + Token */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          type="text"
          value={settings.pageId}
          onChange={(e) => updateLocal({ pageId: e.target.value })}
          placeholder="Page ID"
          className="h-9 px-3 rounded-lg border border-[#cbd5e1] text-xs bg-white outline-none focus:border-[#1877f2] w-full sm:w-44 font-mono"
        />
        <input
          type="password"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder={
            settings.hasAccessToken
              ? `Token đã lưu (${settings.tokenMasked}) — dán mới để đổi`
              : "Page Access Token"
          }
          className="h-9 px-3 rounded-lg border border-[#cbd5e1] text-xs bg-white outline-none focus:border-[#1877f2] flex-1 min-w-[200px]"
        />
        <button
          type="button"
          disabled={verifying}
          onClick={() => void handleVerify()}
          className="h-9 px-3 rounded-lg bg-stone-100 hover:bg-stone-200 text-[#17212f] text-xs font-bold inline-flex items-center gap-1.5 border border-[#dfe5ed] cursor-pointer disabled:opacity-50 shrink-0"
        >
          <PlugsConnected size={14} weight="bold" />
          <span>{verifying ? "Đang kiểm…" : "Kiểm tra"}</span>
        </button>
      </div>

      {/* Hàng 2: Giờ đăng + Vị trí link + Ảnh */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-y border-[#eef2f6]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#64748b]" title="Tự đăng trước khung sale ~40 phút (phút :20)">
            Giờ đăng:
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {HOUR_PRESETS.map(({ hour, saleLabel }) => {
              const active = settings.scheduleHours.includes(hour);
              return (
                <button
                  key={hour}
                  type="button"
                  onClick={() => toggleHour(hour)}
                  title={`Tự đăng lúc ${String(hour).padStart(2, "0")}:20 để báo trước khung sale ${saleLabel}`}
                  className={`px-2 py-1 rounded-md text-xs font-bold border cursor-pointer transition-colors ${
                    active
                      ? "bg-[#17212f] text-white border-[#17212f]"
                      : "bg-white text-[#64748b] border-[#dfe5ed] hover:text-[#17212f]"
                  }`}
                >
                  <span>{hour}h</span>
                  <span className={`ml-0.5 text-[10px] font-semibold ${active ? "text-amber-300" : "text-[#94a3b8]"}`}>
                    →{saleLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-0.5 rounded-lg bg-stone-100 border border-[#e5eaf0]">
            {(
              [
                { id: "first_comment", label: "Link ở comment 1" },
                { id: "caption", label: "Link trên bài" },
              ] as Array<{ id: FacebookLinkPlacement; label: string }>
            ).map((opt) => {
              const active = settings.linkPlacement === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateLocal({ linkPlacement: opt.id }, true)}
                  className={`px-2.5 py-1 rounded-md text-xs border-0 cursor-pointer ${
                    active
                      ? "bg-white text-[#17212f] font-bold shadow-xs"
                      : "bg-transparent text-[#64748b] font-semibold"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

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
            title="Tự động lấy ảnh từ mã giảm giá vừa đồng bộ giống Zalo Bot (dùng ảnh tải lên bên dưới làm dự phòng)"
          >
            <input
              type="checkbox"
              checked={settings.useLiveVoucherImage !== false}
              onChange={(e) => updateLocal({ useLiveVoucherImage: e.target.checked })}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span>Ảnh mã mới</span>
          </label>

          <label
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] cursor-pointer"
            title="Dùng Google AI Studio (Gemini) viết lại mỗi lần đăng để không lặp nội dung"
          >
            <input
              type="checkbox"
              checked={settings.useAiCopy}
              onChange={(e) => updateLocal({ useAiCopy: e.target.checked })}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span>AI viết</span>
          </label>
        </div>
      </div>

      {/* Hàng 3: Ảnh voucher + nút mở rộng Link & Xem trước */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          {settings.imageUrls.map((url, idx) => (
            <div key={url} className="relative w-12 h-12 rounded-lg overflow-hidden border border-[#dfe5ed] bg-stone-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`Ảnh ${idx + 1}`} className="w-full h-full object-cover" />
              <button
                type="button"
                aria-label="Xóa ảnh"
                onClick={() =>
                  updateLocal({ imageUrls: settings.imageUrls.filter((u) => u !== url) })
                }
                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white border-0 inline-flex items-center justify-center cursor-pointer p-0"
              >
                <X size={10} weight="bold" />
              </button>
            </div>
          ))}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void handleUploadImage(e.target.files?.[0] || null)}
          />
          {settings.imageUrls.length < 4 && (
            <button
              type="button"
              disabled={uploadingImg}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3 rounded-lg bg-stone-50 hover:bg-stone-100 text-[#334155] text-xs font-semibold border border-dashed border-[#cbd5e1] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ImageIcon size={15} weight="bold" className="text-[#64748b]" />
              <span>
                {uploadingImg
                  ? "Đang tải…"
                  : settings.useLiveVoucherImage !== false
                    ? `Ảnh dự phòng (${settings.imageUrls.length}/4)`
                    : `Ảnh bài (${settings.imageUrls.length}/4)`}
              </span>
            </button>
          )}
          {settings.useLiveVoucherImage !== false ? (
            <span className="text-[11px] text-[#047857] font-medium">
              Tự lấy ảnh mã vừa đồng bộ
            </span>
          ) : (
            settings.imageUrls.length > 1 && (
              <span className="text-[11px] text-[#64748b]">Xoay vòng 1 ảnh/bài</span>
            )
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
          <span>Link ({enabledLinksCount}) &amp; Xem trước</span>
          {showDetails ? <CaretUp size={13} weight="bold" /> : <CaretDown size={13} weight="bold" />}
        </button>
      </div>

      {/* Chi tiết mở rộng: Link + Xem trước */}
      {showDetails && (
        <div className="mt-3 pt-3 border-t border-dashed border-[#e2e8f0] space-y-3">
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
                className="h-8 px-2.5 rounded-lg border border-[#cbd5e1] text-xs w-40 outline-none focus:border-[#ee4c23]"
              />
              <input
                type="url"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://s.shopee.vn/..."
                className="h-8 px-2.5 rounded-lg border border-[#cbd5e1] text-xs flex-1 min-w-[180px] outline-none focus:border-[#ee4c23]"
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

          {/* Xem trước bài + bình luận (có nút Copy nhanh) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#475569]">
                  Bài viết
                  {previewSource === "ai" && (
                    <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-bold">
                      AI
                    </span>
                  )}
                </span>
                <div className="inline-flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={generatingAi}
                    onClick={() => void handleGenerateAiPreview()}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 hover:text-violet-900 bg-transparent border-0 cursor-pointer p-0 disabled:opacity-50"
                  >
                    <Sparkle size={12} weight="fill" /> {generatingAi ? "Đang viết…" : "AI viết lại"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(preview.caption, "bài viết")}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] hover:text-[#17212f] bg-transparent border-0 cursor-pointer p-0"
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
              </div>
              <pre className="m-0 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#334155] max-h-40 overflow-y-auto">
                {preview.caption}
              </pre>
            </div>

            {preview.firstComment && (
              <div className="rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-2.5">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-[#475569]">Bình luận 1</span>
                  <button
                    type="button"
                    onClick={() => void copyText(preview.firstComment, "bình luận 1")}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] hover:text-[#17212f] bg-transparent border-0 cursor-pointer p-0"
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
                <pre className="m-0 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#334155] max-h-40 overflow-y-auto">
                  {preview.firstComment}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lịch sử gần nhất (chỉ hiện khi đã từng đăng) */}
      {settings.history.length > 0 && (
        <div className="mt-3 pt-2.5 border-t border-[#eef2f6] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#64748b]">
          {settings.history.slice(0, 3).map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  item.status === "success" ? "bg-emerald-500" : "bg-red-500"
                }`}
              />
              <span>{formatShortTime(item.postedAt)}</span>
              {item.status === "success" && item.permalinkUrl ? (
                <a
                  href={item.permalinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-[#1877f2] hover:underline"
                >
                  Xem bài <ArrowSquareOut size={11} />
                </a>
              ) : (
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
