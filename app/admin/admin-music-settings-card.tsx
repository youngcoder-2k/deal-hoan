"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowDown,
  ArrowUp,
  FloppyDisk,
  LinkSimple,
  MusicNotes,
  Pause,
  Play,
  Plus,
  SpeakerHigh,
  Trash,
  UploadSimple,
} from "@phosphor-icons/react";
import {
  DEFAULT_SITE_MUSIC_SETTINGS,
  DEFAULT_SITE_MUSIC_TRACKS,
  isSafeAudioUrl,
  type SiteMusicPlayMode,
  type SiteMusicScope,
  type SiteMusicSettings,
  type SiteMusicTrack,
} from "@/lib/theme/site-theme-types";

export default function AdminMusicSettingsCard({
  music,
  saving,
  onChange,
  onSave,
  getHeaders,
  onToast,
}: {
  music: SiteMusicSettings;
  saving: boolean;
  onChange: (next: SiteMusicSettings) => void;
  onSave: (next: SiteMusicSettings) => Promise<void> | void;
  getHeaders: () => Record<string, string>;
  onToast: (msg: string) => void;
}) {
  const s: SiteMusicSettings = {
    ...DEFAULT_SITE_MUSIC_SETTINGS,
    ...music,
    tracks: Array.isArray(music?.tracks)
      ? music.tracks
      : DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t })),
  };

  const [newTitle, setNewTitle] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [previewTrackId, setPreviewTrackId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.volume = Math.max(0.05, Math.min(1, s.volume));
    }
  }, [s.volume]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = "";
      }
    };
  }, []);

  const stopPreview = () => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setPreviewTrackId(null);
  };

  const togglePreview = (track: SiteMusicTrack) => {
    if (previewTrackId === track.id) {
      stopPreview();
      return;
    }
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.addEventListener("ended", () => setPreviewTrackId(null));
      previewAudioRef.current.addEventListener("error", () => {
        setPreviewTrackId(null);
        onToast("⚠️ Không phát được file nhạc này — kiểm tra lại đường dẫn audio.");
      });
    }
    const audio = previewAudioRef.current;
    audio.pause();
    audio.src = track.url;
    audio.volume = Math.max(0.05, Math.min(1, s.volume));
    audio.currentTime = 0;
    setPreviewTrackId(track.id);
    audio.play().catch(() => {
      setPreviewTrackId(null);
      onToast("⚠️ Trình duyệt không phát được bài hát này.");
    });
  };

  const updateTracks = (nextTracks: SiteMusicTrack[]) => {
    onChange({ ...s, tracks: nextTracks });
  };

  const handleToggleTrack = (id: string) => {
    updateTracks(s.tracks.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t)));
  };

  const handleRenameTrack = (id: string, title: string) => {
    updateTracks(s.tracks.map((t) => (t.id === id ? { ...t, title } : t)));
  };

  const handleMoveTrack = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= s.tracks.length) return;
    const copy = [...s.tracks];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    updateTracks(copy);
  };

  const handleRemoveTrack = (id: string) => {
    if (previewTrackId === id) stopPreview();
    updateTracks(s.tracks.filter((t) => t.id !== id));
  };

  const handleAddByUrl = () => {
    const url = newUrl.trim();
    if (!url) {
      onToast("⚠️ Vui lòng nhập link file nhạc (.mp3, .m4a, .ogg...) hoặc tải file lên.");
      return;
    }
    if (!isSafeAudioUrl(url)) {
      onToast("⚠️ Link nhạc phải bắt đầu bằng https:// hoặc /audio/ và không chứa ký tự không hợp lệ.");
      return;
    }
    if (s.tracks.some((t) => t.url.toLowerCase() === url.toLowerCase())) {
      onToast("⚠️ Bài hát với đường dẫn này đã có trong danh sách.");
      return;
    }
    if (s.tracks.length >= 25) {
      onToast("⚠️ Tối đa 25 bài hát trong danh sách phát.");
      return;
    }

    const fallbackTitle = decodeURIComponent(
      (url.split("/").pop() || `Bài hát ${s.tracks.length + 1}`).split("?")[0]
    )
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[-_]+/g, " ")
      .trim();

    const nextTrack: SiteMusicTrack = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: (newTitle.trim() || fallbackTitle || `Bài hát ${s.tracks.length + 1}`).slice(0, 100),
      url,
      enabled: true,
      builtIn: false,
    };

    updateTracks([...s.tracks, nextTrack]);
    setNewTitle("");
    setNewUrl("");
    onToast(`✓ Đã thêm "${nextTrack.title}" vào danh sách — bấm "Lưu nhạc nền" để áp dụng.`);
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      onToast("⚠️ File nhạc tối đa 15MB. Hãy nén về 96–128 kbps rồi tải lại.");
      return;
    }
    if (s.tracks.length >= 25) {
      onToast("⚠️ Tối đa 25 bài hát trong danh sách phát.");
      return;
    }

    setUploading(true);
    try {
      // 1. Xin Signed Upload URL từ server (tránh giới hạn 4.5MB của Vercel serverless)
      const signRes = await fetch("/api/admin/music/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getHeaders() },
        body: JSON.stringify({
          filename: file.name,
          contentType: file.type || "audio/mpeg",
          size: file.size,
        }),
      });
      const signData = await signRes.json().catch(() => ({}));
      if (!signRes.ok || !signData.success) {
        onToast("⚠️ " + (signData.error || "Không thể khởi tạo tải file nhạc."));
        return;
      }

      let finalPublicUrl: string = signData.publicUrl;
      const suggestedTitle: string = signData.suggestedTitle || file.name.replace(/\.[^.]+$/, "");

      // 2. Upload trực tiếp lên Supabase Storage qua signedUrl
      const putRes = await fetch(signData.signedUrl, {
        method: "PUT",
        headers: {
          "Content-Type": signData.contentType || file.type || "audio/mpeg",
          "x-upsert": "false",
        },
        body: file,
      }).catch(() => null);

      if (!putRes || !putRes.ok) {
        // Fallback upload qua server nếu file <= 4.5MB
        if (file.size <= 4.5 * 1024 * 1024) {
          const fd = new FormData();
          fd.append("file", file);
          const fbRes = await fetch("/api/admin/music/upload", {
            method: "POST",
            headers: { ...getHeaders() },
            body: fd,
          });
          const fbData = await fbRes.json().catch(() => ({}));
          if (!fbRes.ok || !fbData.success || !fbData.publicUrl) {
            onToast("⚠️ " + (fbData.error || "Tải file nhạc lên thất bại."));
            return;
          }
          finalPublicUrl = fbData.publicUrl;
        } else {
          onToast("⚠️ Không upload trực tiếp được lên Supabase Storage. Kiểm tra cấu hình Storage.");
          return;
        }
      }

      const addedTrack: SiteMusicTrack = {
        id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: (newTitle.trim() || suggestedTitle).slice(0, 100),
        url: finalPublicUrl,
        enabled: true,
        builtIn: false,
      };
      const nextSettings: SiteMusicSettings = {
        ...s,
        tracks: [...s.tracks, addedTrack],
      };
      onChange(nextSettings);
      setNewTitle("");
      await onSave(nextSettings);
    } catch {
      onToast("⚠️ Lỗi kết nối khi tải file nhạc lên.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleRestoreDefaults = () => {
    stopPreview();
    onChange({
      ...s,
      tracks: DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t })),
    });
    onToast("✓ Đã khôi phục 2 bài Giáng Sinh mặc định — bấm \"Lưu nhạc nền\" để áp dụng.");
  };

  const enabledCount = s.tracks.filter((t) => t.enabled).length;
  const volumePercent = Math.round(Math.max(0.05, Math.min(1, s.volume)) * 100);

  return (
    <div className="bg-white border border-[#dfe5ed] rounded-xl px-5 py-4 mb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <MusicNotes size={18} weight="bold" className="text-[#ee4c23] shrink-0" />
          <h2 className="text-sm font-bold text-[#17212f] m-0">Nhạc nền website</h2>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-[#475569]">
            {enabledCount}/{s.tracks.length} bài bật
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none px-3 py-1.5 rounded-lg border border-[#dfe5ed] bg-[#f8fafc] hover:border-[#cbd5e1] transition-colors">
            <input
              type="checkbox"
              checked={s.enabled}
              onChange={(e) => onChange({ ...s, enabled: e.target.checked })}
              className="w-3.5 h-3.5 accent-[#ee4c23]"
            />
            <span className={`text-xs font-bold ${s.enabled ? "text-[#047857]" : "text-[#64748b]"}`}>
              {s.enabled ? "Đang bật" : "Đang tắt"}
            </span>
          </label>

          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave(s)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ee4c23] hover:bg-[#d9401c] text-white text-xs font-bold border-0 cursor-pointer disabled:opacity-60 transition-colors"
          >
            <FloppyDisk size={14} weight="bold" />
            <span>{saving ? "Đang lưu…" : "Lưu nhạc nền"}</span>
          </button>
        </div>
      </div>

      {/* Controls: Chế độ phát + Phạm vi + Âm lượng */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4 pb-4 border-b border-[#eef2f6]">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#475569]">Chế độ phát</span>
          <div className="inline-flex p-1 rounded-lg bg-stone-100 border border-[#e5eaf0] w-fit">
            {(
              [
                { id: "random", label: "Ngẫu nhiên" },
                { id: "sequential", label: "Theo thứ tự" },
              ] as Array<{ id: SiteMusicPlayMode; label: string }>
            ).map((opt) => {
              const active = s.playMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...s, playMode: opt.id })}
                  className={`px-2.5 py-1 rounded-md text-xs border-0 cursor-pointer transition-all ${
                    active
                      ? "bg-white text-[#17212f] font-bold shadow-xs"
                      : "bg-transparent text-[#657084] font-semibold hover:text-[#17212f]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#475569]">Áp dụng giao diện</span>
          <div className="inline-flex p-1 rounded-lg bg-stone-100 border border-[#e5eaf0] w-fit">
            {(
              [
                { id: "christmas", label: "Chỉ Giáng Sinh" },
                { id: "all", label: "Mọi giao diện" },
              ] as Array<{ id: SiteMusicScope; label: string }>
            ).map((opt) => {
              const active = s.scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...s, scope: opt.id })}
                  className={`px-2.5 py-1 rounded-md text-xs border-0 cursor-pointer transition-all ${
                    active
                      ? "bg-white text-[#17212f] font-bold shadow-xs"
                      : "bg-transparent text-[#657084] font-semibold hover:text-[#17212f]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-[#475569] flex items-center justify-between">
            <span className="inline-flex items-center gap-1">
              <SpeakerHigh size={14} weight="bold" className="text-[#64748b]" />
              Âm lượng mặc định
            </span>
            <strong className="text-[#ee4c23] tabular-nums">{volumePercent}%</strong>
          </span>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={volumePercent}
            onChange={(e) =>
              onChange({ ...s, volume: Math.max(0.05, Math.min(1, Number(e.target.value) / 100)) })
            }
            className="w-full accent-[#ee4c23] cursor-pointer mt-1"
          />
        </label>
      </div>

      {/* Danh sách bài hát */}
      <div className="space-y-2 mb-4">
        {s.tracks.length === 0 ? (
          <div className="p-4 rounded-lg bg-stone-50 border border-dashed border-[#cbd5e1] text-center text-xs text-[#64748b]">
            Chưa có bài hát nào. Tải file MP3 lên hoặc dán link nhạc bên dưới.
          </div>
        ) : (
          s.tracks.map((track, idx) => {
            const isPlaying = previewTrackId === track.id;
            return (
              <div
                key={track.id}
                className={`flex flex-wrap sm:flex-nowrap items-center gap-2.5 px-3 py-2 rounded-lg border transition-colors ${
                  track.enabled
                    ? "bg-[#f8fafc] border-[#e2e8f0]"
                    : "bg-stone-50/60 border-stone-200/70 opacity-65"
                }`}
              >
                <input
                  type="checkbox"
                  checked={track.enabled}
                  onChange={() => handleToggleTrack(track.id)}
                  title={track.enabled ? "Tắt bài này" : "Bật bài này"}
                  className="w-4 h-4 accent-[#ee4c23] shrink-0 cursor-pointer"
                />

                <button
                  type="button"
                  onClick={() => togglePreview(track)}
                  title={isPlaying ? "Dừng nghe thử" : "Nghe thử bài này"}
                  className={`w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 border cursor-pointer transition-colors ${
                    isPlaying
                      ? "bg-[#ee4c23] text-white border-[#ee4c23]"
                      : "bg-white text-[#17212f] border-[#cbd5e1] hover:border-[#ee4c23] hover:text-[#ee4c23]"
                  }`}
                >
                  {isPlaying ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
                </button>

                <div className="flex-1 min-w-[160px]">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={track.title}
                      onChange={(e) => handleRenameTrack(track.id, e.target.value)}
                      maxLength={100}
                      aria-label={`Tên bài hát ${idx + 1}`}
                      className="w-full bg-transparent text-xs font-bold text-[#17212f] border-0 border-b border-transparent focus:border-[#ee4c23] outline-none py-0.5"
                    />
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        track.builtIn
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-blue-50 text-blue-700 border border-blue-200"
                      }`}
                    >
                      {track.builtIn ? "Sẵn có" : "Custom"}
                    </span>
                  </div>
                  <div
                    className="text-[11px] font-mono text-[#64748b] truncate max-w-[440px]"
                    title={track.url}
                  >
                    {track.url}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveTrack(idx, -1)}
                    title="Đưa lên trên"
                    className="w-7 h-7 rounded-md inline-flex items-center justify-center bg-white border border-[#e2e8f0] text-[#475569] hover:text-[#17212f] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp size={13} weight="bold" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === s.tracks.length - 1}
                    onClick={() => handleMoveTrack(idx, 1)}
                    title="Đưa xuống dưới"
                    className="w-7 h-7 rounded-md inline-flex items-center justify-center bg-white border border-[#e2e8f0] text-[#475569] hover:text-[#17212f] disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown size={13} weight="bold" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveTrack(track.id)}
                    title="Xóa bài khỏi danh sách"
                    className="w-7 h-7 rounded-md inline-flex items-center justify-center bg-white border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash size={13} weight="bold" />
                  </button>
                </div>
              </div>
            );
          })
        )}

        {s.enabled && enabledCount === 0 && (
          <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Chưa bật bài hát nào — nút nhạc nền sẽ tạm ẩn ngoài trang người dùng cho đến khi bật ít nhất 1 bài.
          </div>
        )}
      </div>

      {/* Thêm bài hát mới: Upload MP3 hoặc dán link */}
      <div className="pt-3 border-t border-dashed border-[#e2e8f0] space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Tên bài hát (tùy chọn)..."
            maxLength={100}
            className="h-9 px-3 rounded-lg border border-[#cbd5e1] text-xs bg-white outline-none focus:border-[#ee4c23] w-full sm:w-48"
          />
          <div className="relative flex-1 min-w-[200px]">
            <LinkSimple
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748b]"
            />
            <input
              type="url"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddByUrl();
                }
              }}
              placeholder="Dán link nhạc trực tiếp (https://...mp3 hoặc /audio/...)..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#cbd5e1] text-xs bg-white outline-none focus:border-[#ee4c23]"
            />
          </div>
          <button
            type="button"
            onClick={handleAddByUrl}
            className="h-9 px-3 rounded-lg bg-[#17212f] hover:bg-[#0f172a] text-white text-xs font-bold inline-flex items-center gap-1 border-0 cursor-pointer shrink-0"
          >
            <Plus size={14} weight="bold" />
            <span>Thêm link</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.ogg,.wav,.aac"
            className="hidden"
            onChange={(e) => void handleFileUpload(e.target.files?.[0] || null)}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <UploadSimple size={14} weight="bold" />
            <span>{uploading ? "Đang tải lên…" : "Tải file MP3"}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748b]">
          <span>
            Hỗ trợ tải trực tiếp file <code>.mp3 / .m4a / .ogg / .wav</code> (tối đa 15MB) hoặc dán link audio HTTPS.
          </span>
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748b] hover:text-[#17212f] bg-transparent border-0 cursor-pointer p-0"
          >
            <ArrowCounterClockwise size={12} weight="bold" />
            <span>Khôi phục 2 bài mặc định</span>
          </button>
        </div>
      </div>
    </div>
  );
}
