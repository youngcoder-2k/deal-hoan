"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSiteTheme } from "./site-theme-provider";
import s from "./christmas-music-player.module.css";

const YOUTUBE_VIDEO_ID = "LUjn3RpkcKY";
const DEFAULT_VOLUME = 35;

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setVolume: (volume: number) => void;
  getPlayerState: () => number;
  getIframe?: () => HTMLIFrameElement;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
    __dealhoanYtApiCallbacks?: Array<() => void>;
  }
}

function loadYouTubeIframeApi(onReady: () => void) {
  if (typeof window === "undefined") return;
  if (window.YT?.Player) {
    onReady();
    return;
  }

  if (!window.__dealhoanYtApiCallbacks) {
    window.__dealhoanYtApiCallbacks = [];
  }
  window.__dealhoanYtApiCallbacks.push(onReady);

  const prevCallback = window.onYouTubeIframeAPIReady;
  window.onYouTubeIframeAPIReady = () => {
    try {
      prevCallback?.();
    } catch {}
    const list = window.__dealhoanYtApiCallbacks ?? [];
    window.__dealhoanYtApiCallbacks = [];
    for (const fn of list) {
      try {
        fn();
      } catch {}
    }
  };

  if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    document.head.appendChild(script);
  }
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
 * Phát nhạc nền Giáng Sinh (chỉ âm thanh, ẩn hoàn toàn khung video YouTube)
 * kèm nút bật/tắt âm thanh gọn ở góc dưới bên trái.
 * Chỉ kích hoạt khi theme Giáng Sinh đang bật (tự tắt trên /admin hoặc khi đổi về theme Mặc định).
 */
export default function ChristmasMusicPlayer() {
  const { isChristmas } = useSiteTheme();
  const hostRef = useRef<HTMLDivElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const isEnabledRef = useRef(true);
  const isAudibleRef = useRef(false);
  const userGestureAttemptedRef = useRef(false);
  const [isEnabled, setIsEnabled] = useState(true);
  const [isAudible, setIsAudible] = useState(false);

  const syncAudibleState = useCallback(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current || !isEnabledRef.current) {
      isAudibleRef.current = false;
      setIsAudible(false);
      return false;
    }
    try {
      const state = player.getPlayerState?.();
      const audibleNow = state === 1 && !Boolean(player.isMuted?.());
      isAudibleRef.current = audibleNow;
      setIsAudible(audibleNow);
      return audibleNow;
    } catch {
      return false;
    }
  }, []);

  const unmuteAndEnsurePlaying = useCallback(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current || !isEnabledRef.current) return;
    try {
      const state = player.getPlayerState?.();
      player.unMute();
      player.setVolume(DEFAULT_VOLUME);
      // Nếu đang phát ấm (state === 1) chỉ cần unMute đồng bộ là có tiếng tức thì trên iOS/Android mà không bị khựng lại
      if (state !== 1 && state !== 3) {
        player.playVideo();
      }
      window.setTimeout(syncAudibleState, 160);
      window.setTimeout(syncAudibleState, 550);
    } catch {}
  }, [syncAudibleState]);

  useEffect(() => {
    if (!isChristmas) {
      readyRef.current = false;
      isAudibleRef.current = false;
      userGestureAttemptedRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {}
      playerRef.current = null;
      return;
    }

    isEnabledRef.current = true;
    isAudibleRef.current = false;
    userGestureAttemptedRef.current = false;
    let disposed = false;
    const timers: number[] = [];

    const scheduleTimer = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!disposed) fn();
      }, ms);
      timers.push(id);
    };

    const isIOSWebKit =
      typeof navigator !== "undefined" &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

    const mountPlayer = () => {
      if (disposed || !hostRef.current || !window.YT?.Player) return;
      // Tạo node con sạch cho YT.Player để destroy() không gỡ mất ref của React
      hostRef.current.innerHTML = "";
      const targetEl = document.createElement("div");
      hostRef.current.appendChild(targetEl);

      const player = new window.YT.Player(targetEl, {
        width: 200,
        height: 200,
        videoId: YOUTUBE_VIDEO_ID,
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          loop: 1,
          modestbranding: 1,
          playsinline: 1,
          playlist: YOUTUBE_VIDEO_ID,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (disposed) return;
            readyRef.current = true;
            setIsEnabled(isEnabledRef.current);

            try {
              const iframeEl = event.target.getIframe?.();
              if (iframeEl) {
                iframeEl.setAttribute("tabindex", "-1");
                iframeEl.setAttribute("aria-hidden", "true");
              }
            } catch {}

            try {
              event.target.setVolume(DEFAULT_VOLUME);
              if (!isEnabledRef.current) {
                event.target.mute();
                event.target.pauseVideo();
                isAudibleRef.current = false;
                setIsAudible(false);
                return;
              }

              // Luôn chạy ấm ở chế độ mute trước để mọi trình duyệt cho phép autoplay ngay
              event.target.mute();
              event.target.playVideo();

              const hasUserActivation = Boolean(
                (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } })
                  .userActivation?.hasBeenActive
              );

              // Luôn thử tự mở tiếng trên Desktop / DevTools tablet-mobile / Android;
              // chỉ bỏ qua bước thử không chạm trên iOS/iPadOS thật (vì WebKit iOS chặn 100% trước cú chạm đầu)
              if (!isIOSWebKit || hasUserActivation || userGestureAttemptedRef.current) {
                scheduleTimer(() => {
                  if (!isEnabledRef.current) return;
                  try {
                    event.target.unMute();
                    event.target.setVolume(DEFAULT_VOLUME);
                  } catch {}

                  scheduleTimer(() => {
                    if (!isEnabledRef.current) return;
                    try {
                      const state = event.target.getPlayerState?.();
                      const mutedNow = Boolean(event.target.isMuted?.());
                      if (state === 1 && !mutedNow) {
                        isAudibleRef.current = true;
                        setIsAudible(true);
                      } else if (state !== 1 && state !== 3) {
                        // Trình duyệt chặn mở tiếng trước tương tác -> giữ luồng ấm muted để bật tức thì khi chạm
                        event.target.mute();
                        event.target.playVideo();
                        isAudibleRef.current = false;
                        setIsAudible(false);
                      }
                    } catch {}
                  }, 500);
                }, 250);
              }
            } catch {}
          },
          onStateChange: (event) => {
            if (disposed) return;
            // 1 = PLAYING, 0 = ENDED, 2 = PAUSED
            if (event.data === 1) {
              if (!isEnabledRef.current) {
                try {
                  event.target.mute();
                  event.target.pauseVideo();
                } catch {}
                isAudibleRef.current = false;
                setIsAudible(false);
                return;
              }
              const audibleNow = !Boolean(event.target.isMuted?.());
              isAudibleRef.current = audibleNow;
              setIsAudible(audibleNow);
            } else if (event.data === 0) {
              if (isEnabledRef.current) {
                try {
                  event.target.seekTo(0, true);
                  event.target.playVideo();
                } catch {}
              } else {
                isAudibleRef.current = false;
                setIsAudible(false);
              }
            } else if (event.data === 2) {
              isAudibleRef.current = false;
              setIsAudible(false);
            }
          },
          onError: () => {
            if (!disposed) {
              isAudibleRef.current = false;
              setIsAudible(false);
            }
          },
        },
      });

      playerRef.current = player;
    };

    loadYouTubeIframeApi(mountPlayer);

    // Mở tiếng đồng bộ ngay cú chạm / click / phím đầu tiên (iOS/iPadOS Safari yêu cầu touchend/click đồng bộ)
    const unlockOnFirstGesture = (event: Event) => {
      if (disposed || !isEnabledRef.current) return;
      userGestureAttemptedRef.current = true;
      if (
        toggleBtnRef.current &&
        event.target instanceof Node &&
        toggleBtnRef.current.contains(event.target)
      ) {
        return;
      }
      const player = playerRef.current;
      if (!player || !readyRef.current) return;
      try {
        const state = player.getPlayerState?.();
        const mutedNow = Boolean(player.isMuted?.());
        if (state !== 1 || mutedNow) {
          player.unMute();
          player.setVolume(DEFAULT_VOLUME);
          if (state !== 1 && state !== 3) {
            player.playVideo();
          }
          scheduleTimer(syncAudibleState, 160);
          scheduleTimer(syncAudibleState, 550);
        } else if (!isAudibleRef.current) {
          isAudibleRef.current = true;
          setIsAudible(true);
        }
      } catch {}
    };

    // Không dùng touchstart để tránh iOS Safari hủy luồng phát ấm khi người dùng chỉ bắt đầu chạm cuộn trang
    window.addEventListener("touchend", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("pointerup", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("click", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("keydown", unlockOnFirstGesture, { capture: true, passive: true });
    if (!isIOSWebKit) {
      window.addEventListener("pointerdown", unlockOnFirstGesture, { capture: true, passive: true });
      window.addEventListener("mousedown", unlockOnFirstGesture, { capture: true, passive: true });
    }

    return () => {
      disposed = true;
      readyRef.current = false;
      isAudibleRef.current = false;
      for (const id of timers) window.clearTimeout(id);
      window.removeEventListener("touchend", unlockOnFirstGesture, true);
      window.removeEventListener("pointerup", unlockOnFirstGesture, true);
      window.removeEventListener("click", unlockOnFirstGesture, true);
      window.removeEventListener("keydown", unlockOnFirstGesture, true);
      if (!isIOSWebKit) {
        window.removeEventListener("pointerdown", unlockOnFirstGesture, true);
        window.removeEventListener("mousedown", unlockOnFirstGesture, true);
      }
      try {
        playerRef.current?.destroy();
      } catch {}
      playerRef.current = null;
    };
  }, [isChristmas, syncAudibleState]);

  const handleToggle = () => {
    userGestureAttemptedRef.current = true;
    const player = playerRef.current;
    const liveAudible =
      isAudibleRef.current ||
      Boolean(
        player &&
          readyRef.current &&
          player.getPlayerState?.() === 1 &&
          !Boolean(player.isMuted?.())
      );

    // Nếu đang mặc định bật nhưng trình duyệt chặn tiếng ban đầu -> bấm 1 lần vào nút loa là mở tiếng ngay
    if (isEnabledRef.current && !liveAudible) {
      unmuteAndEnsurePlaying();
      return;
    }

    const nextEnabled = !isEnabledRef.current;
    isEnabledRef.current = nextEnabled;
    setIsEnabled(nextEnabled);

    if (!nextEnabled) {
      isAudibleRef.current = false;
      setIsAudible(false);
      try {
        player?.mute();
        player?.pauseVideo();
      } catch {}
      return;
    }

    unmuteAndEnsurePlaying();
  };

  if (!isChristmas) return null;

  return (
    <>
      <div ref={hostRef} className={s.hiddenHost} aria-hidden="true" />
      <div className={s.root}>
        <button
          ref={toggleBtnRef}
          type="button"
          onClick={handleToggle}
          className={`${s.toggleBtn} ${isEnabled ? "" : s.muted}`}
          aria-label={isEnabled ? "Tắt nhạc nền Giáng Sinh" : "Bật nhạc nền Giáng Sinh"}
          aria-pressed={isEnabled}
          title={isEnabled ? "Đang bật nhạc Giáng Sinh — Bấm để tắt" : "Đang tắt nhạc Giáng Sinh — Bấm để bật"}
        >
          {isEnabled && !isAudible && <span className={s.pulseRing} aria-hidden="true" />}
          {isEnabled ? <SpeakerOnIcon /> : <SpeakerOffIcon />}
          {isEnabled && isAudible && <span className={s.waveDot} aria-hidden="true" />}
        </button>
      </div>
    </>
  );
}
