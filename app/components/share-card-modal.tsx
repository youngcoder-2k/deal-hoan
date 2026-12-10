"use client";

import { useEffect, useMemo, useState } from "react";
import { X } from "@phosphor-icons/react/dist/csr/X";
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { ShareNetwork } from "@phosphor-icons/react/dist/csr/ShareNetwork";
import {
  buildWithdrawalShareCaption,
  buildWithdrawalShareFilename,
  type ShareCardUserContext,
  type WithdrawalSharePayload,
} from "@/lib/share/share-card-content";
import { renderWithdrawalShareCardBlob } from "@/lib/share/render-share-card";
import s from "./share-card-modal.module.css";

interface ShareCardModalProps {
  payload: WithdrawalSharePayload;
  userCtx: ShareCardUserContext;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export default function ShareCardModal({
  payload,
  userCtx,
  onClose,
  onNotify,
}: ShareCardModalProps) {
  const [renderState, setRenderState] = useState<{
    key: string;
    blob: Blob | null;
    dataUrl: string | null;
    error: string;
  }>({ key: "", blob: null, dataUrl: null, error: "" });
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
    () => buildWithdrawalShareCaption(payload, effectiveCtx),
    [payload, effectiveCtx]
  );
  const filename = useMemo(() => buildWithdrawalShareFilename(), []);

  const renderKey = useMemo(
    () => `${JSON.stringify(payload)}:${effectiveCtx.userId ?? ""}:${effectiveCtx.welcomeReward ?? ""}`,
    [payload, effectiveCtx.userId, effectiveCtx.welcomeReward]
  );
  const rendering = renderState.key !== renderKey;
  const rendered =
    !rendering && renderState.blob && renderState.dataUrl
      ? { blob: renderState.blob, dataUrl: renderState.dataUrl }
      : null;
  const error = !rendering ? renderState.error : "";

  useEffect(() => {
    let cancelled = false;
    renderWithdrawalShareCardBlob(payload, effectiveCtx)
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
  }, [payload, effectiveCtx, renderKey]);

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
    onNotify?.("✓ Đã tải ảnh khoe rút tiền!");
  };

  const handleShare = async () => {
    if (!rendered || sharing) return;
    setSharing(true);
    try {
      if (typeof File !== "undefined" && typeof navigator !== "undefined") {
        const file = new File([rendered.blob], filename, { type: "image/png" });
        if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: "Rút tiền hoàn thành công từ DealHoàn",
            text: caption,
          });
          onNotify?.("✓ Đã mở chia sẻ ảnh!");
          return;
        }
      }

      if (
        typeof navigator !== "undefined" &&
        typeof ClipboardItem !== "undefined" &&
        navigator.clipboard?.write
      ) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": rendered.blob }),
        ]);
        onNotify?.("✓ Đã sao chép ảnh — dán trực tiếp lên Zalo/Facebook!");
        return;
      }

      handleDownload();
    } catch (err) {
      if (err instanceof Error && err.name !== "AbortError") {
        handleDownload();
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      className={s.overlay}
      role="dialog"
      aria-modal="true"
      aria-label="Ảnh khoe rút tiền thành công"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className={s.dialog} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={s.closeBtn}
          onClick={onClose}
          aria-label="Đóng khung ảnh"
        >
          <X size={16} weight="bold" />
        </button>

        <div className={s.previewStage}>
          {rendering ? (
            <div className={s.previewLoading}>Đang tạo ảnh…</div>
          ) : error ? (
            <div className={s.previewLoading}>{error}</div>
          ) : rendered ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={rendered.dataUrl}
              alt="Xem trước ảnh rút tiền DealHoàn"
              className={s.previewImg}
            />
          ) : null}
        </div>

        <div className={s.actions}>
          <button
            type="button"
            className={s.btnPrimary}
            disabled={rendering || !rendered || sharing}
            onClick={() => void handleShare()}
          >
            <ShareNetwork size={18} weight="bold" />
            <span>{sharing ? "Đang mở…" : "Chia sẻ ngay"}</span>
          </button>
          <button
            type="button"
            className={s.btnSecondary}
            disabled={rendering || !rendered}
            onClick={handleDownload}
          >
            <DownloadSimple size={18} weight="bold" />
            <span>Tải ảnh PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}
