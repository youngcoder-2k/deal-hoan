"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSiteTheme } from "./site-theme-provider";
import s from "./christmas-music-player.module.css";

export const CHRISTMAS_AUDIO_TRACKS = [
  "/audio/christmas-bg.mp3",
  "/audio/christmas-last-christmas.mp3",
] as const;

const DEFAULT_VOLUME = 0.35;

/**
 * Chọn ngẫu nhiên 1 chỉ số bài hát trong danh sách [0, trackCount - 1].
 */
export function pickRandomTrackIndex(trackCount: number, rng: () => number = Math.random): number {
  if (trackCount <= 1) return 0;
  const raw = Math.floor(rng() * trackCount);
  return Math.max(0, Math.min(trackCount - 1, raw));
}

/**
 * Chọn ngẫu nhiên bài tiếp theo KHÁC bài hiện tại (khi danh sách có >= 2 bài)
 * để tránh lặp lại cùng 1 bài ngay sau khi vừa phát xong.
 */
export function pickNextRandomTrackIndex(
  currentIndex: number,
  trackCount: number,
  rng: () => number = Math.random
): number {
  if (trackCount <= 1) return 0;
  const offset = 1 + Math.floor(rng() * (trackCount - 1));
  const safeOffset = Math.max(1, Math.min(trackCount - 1, offset));
  const safeCurrent = ((currentIndex % trackCount) + trackCount) % trackCount;
  return (safeCurrent + safeOffset) % trackCount;
}

function SpeakerOnIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fillOpacity="0.18" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function SpeakerOffIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

/**
 * Phát nhạc nền Giáng Sinh trực tiếp bằng thẻ <audio> (.mp3 nội bộ)
 * chọn ngẫu nhiên từ danh sách bài hát Giáng Sinh và tự chuyển sang bài khác khi phát xong.
 * Chỉ kích hoạt khi theme Giáng Sinh đang bật (tự tắt trên /admin hoặc khi đổi về theme Mặc định).
 */
export default function ChristmasMusicPlayer() {
  const { isChristmas } = useSiteTheme();
  const audioRef = useRef<HTMLAudioElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const isEnabledRef = useRef(true);
  const isAudibleRef = useRef(false);
  const trackIndexRef = useRef(0);
  const [isEnabled, setIsEnabled] = useState(true);
  const [isAudible, setIsAudible] = useState(false);

  const attemptPlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !isEnabledRef.current) return;
    audio.muted = false;
    audio.volume = DEFAULT_VOLUME;
    try {
      const promise = audio.play();
      if (promise && typeof promise.then === "function") {
        promise
          .then(() => {
            if (!isEnabledRef.current) {
              audio.pause();
              return;
            }
            isAudibleRef.current = true;
            setIsAudible(true);
          })
          .catch(() => {
            // Trình duyệt chặn autoplay trước tương tác đầu tiên -> chờ sự kiện chạm/click đầu tiên
            isAudibleRef.current = false;
            setIsAudible(false);
          });
      }
    } catch {
      isAudibleRef.current = false;
      setIsAudible(false);
    }
  }, []);

  useEffect(() => {
    if (!isChristmas) {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
      isAudibleRef.current = false;
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    isEnabledRef.current = true;
    audio.muted = false;
    audio.volume = DEFAULT_VOLUME;

    // Chọn ngẫu nhiên bài mở đầu trên client (SSR luôn render bài 0 để không lệch hydration)
    const startIndex = pickRandomTrackIndex(CHRISTMAS_AUDIO_TRACKS.length);
    trackIndexRef.current = startIndex;
    const startSrc = CHRISTMAS_AUDIO_TRACKS[startIndex];
    if (audio.getAttribute("src") !== startSrc) {
      audio.src = startSrc;
      audio.load();
    }

    let disposed = false;
    let listenersAttached = true;
    let errorRetries = 0;

    const detachUnlockListeners = () => {
      if (!listenersAttached) return;
      listenersAttached = false;
      window.removeEventListener("touchstart", unlockOnGesture, true);
      window.removeEventListener("touchend", unlockOnGesture, true);
      window.removeEventListener("pointerdown", unlockOnGesture, true);
      window.removeEventListener("mousedown", unlockOnGesture, true);
      window.removeEventListener("click", unlockOnGesture, true);
      window.removeEventListener("keydown", unlockOnGesture, true);
      document.removeEventListener("WeixinJSBridgeReady", onBridgeReady);
    };

    const switchToNextTrack = () => {
      const nextIndex = pickNextRandomTrackIndex(
        trackIndexRef.current,
        CHRISTMAS_AUDIO_TRACKS.length
      );
      trackIndexRef.current = nextIndex;
      audio.src = CHRISTMAS_AUDIO_TRACKS[nextIndex];
      audio.currentTime = 0;
      audio.load();
      if (isEnabledRef.current) {
        attemptPlay();
      }
    };

    const handlePlaying = () => {
      if (disposed) return;
      if (!isEnabledRef.current) {
        audio.pause();
        return;
      }
      errorRetries = 0;
      isAudibleRef.current = true;
      setIsAudible(true);
      detachUnlockListeners();
    };

    const handlePause = () => {
      if (disposed || audio.ended) return;
      isAudibleRef.current = false;
      setIsAudible(false);
    };

    const handleEnded = () => {
      if (disposed || !isEnabledRef.current) return;
      switchToNextTrack();
    };

    const handleError = () => {
      if (disposed || !isEnabledRef.current) return;
      if (errorRetries >= CHRISTMAS_AUDIO_TRACKS.length - 1) return;
      errorRetries += 1;
      switchToNextTrack();
    };

    const unlockOnGesture = (event: Event) => {
      if (disposed || !isEnabledRef.current) return;
      if (
        toggleBtnRef.current &&
        event.target instanceof Node &&
        toggleBtnRef.current.contains(event.target)
      ) {
        return;
      }
      if (!audio.paused && !audio.muted) {
        isAudibleRef.current = true;
        setIsAudible(true);
        detachUnlockListeners();
        return;
      }
      attemptPlay();
    };

    const onBridgeReady = () => {
      if (!disposed && isEnabledRef.current && audio.paused) {
        attemptPlay();
      }
    };

    const handleVisibilityChange = () => {
      if (
        !disposed &&
        document.visibilityState === "visible" &&
        isEnabledRef.current &&
        audio.paused
      ) {
        attemptPlay();
      }
    };

    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);
    window.addEventListener("touchstart", unlockOnGesture, { capture: true, passive: true });
    window.addEventListener("touchend", unlockOnGesture, { capture: true, passive: true });
    window.addEventListener("pointerdown", unlockOnGesture, { capture: true, passive: true });
    window.addEventListener("mousedown", unlockOnGesture, { capture: true, passive: true });
    window.addEventListener("click", unlockOnGesture, { capture: true, passive: true });
    window.addEventListener("keydown", unlockOnGesture, { capture: true, passive: true });
    document.addEventListener("WeixinJSBridgeReady", onBridgeReady);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Thử tự phát ngay khi vào trang (thành công ngay trên Zalo/FB Android WebView & trình duyệt cho phép)
    attemptPlay();

    return () => {
      disposed = true;
      isAudibleRef.current = false;
      detachUnlockListeners();
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      audio.pause();
    };
  }, [isChristmas, attemptPlay]);

  const handleToggle = () => {
    const audio = audioRef.current;
    const liveAudible = isAudibleRef.current || Boolean(audio && !audio.paused && !audio.muted);

    // Nếu đang mặc định bật nhưng trình duyệt chặn autoplay ban đầu -> bấm 1 lần mở nhạc ngay
    if (isEnabledRef.current && !liveAudible) {
      attemptPlay();
      return;
    }

    const nextEnabled = !isEnabledRef.current;
    isEnabledRef.current = nextEnabled;
    setIsEnabled(nextEnabled);

    if (!nextEnabled) {
      isAudibleRef.current = false;
      setIsAudible(false);
      audio?.pause();
      return;
    }

    attemptPlay();
  };

  if (!isChristmas) return null;

  const isWaitingUnlock = isEnabled && !isAudible;
  const btnClassName = [
    s.toggleBtn,
    !isEnabled ? s.muted : isAudible ? s.playing : s.attention,
  ].join(" ");

  return (
    <div className={`christmas-music-root ${s.root}`}>
      <audio
        ref={audioRef}
        src={CHRISTMAS_AUDIO_TRACKS[0]}
        autoPlay
        loop={CHRISTMAS_AUDIO_TRACKS.length <= 1}
        preload="auto"
        playsInline
        aria-hidden="true"
      />
      <button
        ref={toggleBtnRef}
        type="button"
        onClick={handleToggle}
        className={btnClassName}
        aria-label={isEnabled ? "Tắt nhạc nền Giáng Sinh" : "Bật nhạc nền Giáng Sinh"}
        aria-pressed={isEnabled}
        title={isEnabled ? "Đang bật nhạc Giáng Sinh — Bấm để tắt" : "Đang tắt nhạc Giáng Sinh — Bấm để bật"}
      >
        {isEnabled && (
          <span className={s.orbClip} aria-hidden="true">
            <span className={s.shimmer} />
          </span>
        )}
        {isWaitingUnlock && (
          <>
            <span className={s.pulseRing} aria-hidden="true" />
            <span className={s.pulseRingSecondary} aria-hidden="true" />
          </>
        )}
        {isEnabled && (
          <>
            <span className={s.floatNote} aria-hidden="true">
              ♪
            </span>
            <span className={s.floatNoteAlt} aria-hidden="true">
              ♫
            </span>
          </>
        )}
        <span className={s.iconWrap}>
          {isEnabled ? <SpeakerOnIcon /> : <SpeakerOffIcon />}
        </span>
        {isEnabled && isAudible && (
          <span className={s.waveDot} aria-hidden="true">
            <span className={s.eqBar} />
            <span className={s.eqBar} />
            <span className={s.eqBar} />
          </span>
        )}
      </button>
    </div>
  );
}
