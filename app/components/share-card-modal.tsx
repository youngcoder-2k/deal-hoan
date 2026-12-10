"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "@phosphor-icons/react/dist/csr/X";
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { ShareNetwork } from "@phosphor-icons/react/dist/csr/ShareNetwork";
import { Copy } from "@phosphor-icons/react/dist/csr/Copy";
import { CheckCircle } from "@phosphor-icons/react/dist/csr/CheckCircle";
import {
  buildShareCaption,
  buildShareFilename,
  getSharerIncentiveNote,
  type ShareCardFormat,
  type ShareCardPayload,
  type ShareCardUserContext,
} from "@/lib/share/share-card-content";
import { renderShareCardBlob } from "@/lib/share/render-share-card";
import s from "./share-card-modal.module.css";

interface ShareCardModalProps {
  payload: ShareCardPayload;
  userCtx: ShareCardUserContext;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== "undefined") {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export default function ShareCardModal({
  payload,
  userCtx,
  onClose,
  onNotify,
}: ShareCardModalProps) {
  const [format, setFormat] = useState<ShareCardFormat>("post");
  const [renderState, setRenderState] = useState<{
    key: string;
    blob: Blob | null;
    dataUrl: string | null;
    error: string;
  }>({ key: "", blob: null, dataUrl: null, error: "" });
  const [copiedCaption, setCopiedCaption] = useState<boolean>(false);
  const [sharing, setSharing] = useState<boolean>(false);

  const effectiveCtx = useMemo<ShareCardUserContext>(
    () => ({
      ...userCtx,
      origin:
        userCtx.origin ||
        (typeof window !== "undefined" ? window.location.origin : undefined),
    }),
    [userCtx]
  );

  const caption = useMemo(
    () => buildShareCaption(payload, effectiveCtx),
    [payload, effectiveCtx]
  );
  const incentiveNote = useMemo(
    () => getSharerIncentiveNote(effectiveCtx),
    [effectiveCtx]
  );
  const filename = useMemo(
    () => buildShareFilename(payload, format),
    [payload, format]
  );

  const canNativeShareFile = useMemo(() => {
    if (typeof navigator === "undefined" || typeof File === "undefined") return false;
    if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
      return false;
    }
    try {
      const probe = new File([new Uint8Array(1)], "probe.png", { type: "image/png" });
      return navigator.canShare({ files: [probe] });
    } catch {
      return false;
    }
  }, []);

  const renderKey = useMemo(
    () => `${format}:${JSON.stringify(payload)}:${effectiveCtx.userId ?? ""}:${effectiveCtx.welcomeReward ?? ""}`,
    [format, payload, effectiveCtx.userId, effectiveCtx.welcomeReward]
  );
  const rendering = renderState.key !== renderKey;
  const rendered =
    !rendering && renderState.blob && renderState.dataUrl
      ? { blob: renderState.blob, dataUrl: renderState.dataUrl }
      : null;
  const error = !rendering ? renderState.error : "";

  useEffect(() => {
    let cancelled = false;
    renderShareCardBlob(payload, effectiveCtx, format)
      .then((res) => {
        if (!cancelled) {
          setRenderState({
            key: renderKey,
            blob: res.blob,
            dataUrl: res.dataUrl,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRenderState({
            key: renderKey,
            blob: null,
            dataUrl: null,
            error: err instanceof Error ? err.message : "Không thể tạo ảnh chia sẻ.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [payload, effectiveCtx, format, renderKey]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDownload = () => {
    if (!rendered) return;
    const blobUrl = URL.createObjectURL(rendered.blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    onNotify?.("✓ Đã tải ảnh khoe tiền hoàn!");
  };

  const handleNativeShare = async () => {
    if (!rendered || sharing) return;
    setSharing(true);
    try {
      const file = new File([rendered.blob], filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: "Hoàn tiền thật từ DealHoàn",
          text: caption,
        });
        onNotify?.("✓ Đã mở chia sẻ ảnh!");
      } else {
        handleDownload();
      }
    } catch (err) {
      // User dismissed share sheet -> no error toast needed
      if (err instanceof Error && err.name !== "AbortError") {
        handleDownload();
      }
    } finally {
      setSharing(false);
    }
  };

  const handleCopyCaption = async () => {
    const ok = await copyText(caption);
    if (ok) {
      setCopiedCaption(true);
      onNotify?.("✓ Đã sao chép caption + link mời!");
      setTimeout(() => setCopiedCaption(false), 1800);
    }
  };

  const modalTitle =
    payload.kind === "withdrawal"
      ? "Ảnh khoe rút tiền thành công"
      : payload.kind === "invite"
        ? "Ảnh mã QR mời bạn bè"
        : "Ảnh khoe tiền hoàn";

  return (
    <div
      className={s.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className={s.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={s.header}>
          <div className={s.titleGroup}>
            <h3 className={s.title}>{modalTitle}</h3>
            <p className={s.subtitle}>
              Đăng Threads, Story, TikTok hoặc gửi nhóm bạn bè
            </p>
          </div>
          <button
            type="button"
            className={s.closeBtn}
            onClick={onClose}
            aria-label="Đóng khung tạo ảnh"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        <div className={s.body}>
          <div className={s.formatTabs} role="tablist" aria-label="Chọn tỷ lệ ảnh">
            <button
              type="button"
              role="tab"
              aria-selected={format === "post"}
              className={`${s.formatTab} ${format === "post" ? s.formatTabActive : ""}`}
              onClick={() => setFormat("post")}
            >
              Bài đăng (4:5 · Threads / FB)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={format === "story"}
              className={`${s.formatTab} ${format === "story" ? s.formatTabActive : ""}`}
              onClick={() => setFormat("story")}
            >
              Story dọc (9:16 · TikTok / IG)
            </button>
          </div>

          <div className={s.previewStage}>
            {rendering ? (
              <div className={s.previewLoading}>Đang tạo ảnh nét cao + mã QR…</div>
            ) : error ? (
              <div className={s.previewLoading}>{error}</div>
            ) : rendered ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={rendered.dataUrl}
                alt="Xem trước ảnh chia sẻ DealHoàn"
                className={s.previewImg}
              />
            ) : null}
          </div>

          <p className={s.incentiveNote}>{incentiveNote}</p>

          <div className={s.captionBox}>
            <div className={s.captionHeader}>
              <span className={s.captionLabel}>Caption mẫu (kèm link của bạn)</span>
              <button
                type="button"
                className={`${s.copyCaptionBtn} ${copiedCaption ? s.copyCaptionDone : ""}`}
                onClick={handleCopyCaption}
              >
                {copiedCaption ? (
                  <>
                    <CheckCircle size={14} weight="bold" /> Đã copy
                  </>
                ) : (
                  <>
                    <Copy size={14} weight="bold" /> Copy caption
                  </>
                )}
              </button>
            </div>
            <textarea
              className={s.captionText}
              readOnly
              value={caption}
              aria-label="Caption chia sẻ mẫu"
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>

          <div className={`${s.actions} ${!canNativeShareFile ? s.actionsSingle : ""}`}>
            {canNativeShareFile && (
              <button
                type="button"
                className={s.btnPrimary}
                disabled={rendering || !rendered || sharing}
                onClick={() => void handleNativeShare()}
              >
                <ShareNetwork size={18} weight="bold" />
                <span>{sharing ? "Đang mở…" : "Chia sẻ ngay"}</span>
              </button>
            )}
            <button
              type="button"
              className={canNativeShareFile ? s.btnSecondary : s.btnPrimary}
              disabled={rendering || !rendered}
              onClick={handleDownload}
            >
              <DownloadSimple size={18} weight="bold" />
              <span>Tải ảnh PNG</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
