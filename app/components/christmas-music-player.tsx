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
  const isPlayingRef = useRef(false);
  const [isEnabled, setIsEnabled] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);

  const startPlayback = useCallback(() => {
    const player = playerRef.current;
    if (!player || !readyRef.current || !isEnabledRef.current) return;
    try {
      player.unMute();
      player.setVolume(DEFAULT_VOLUME);
      player.playVideo();
    } catch {}
  }, []);

  useEffect(() => {
    if (!isChristmas) {
      readyRef.current = false;
      isPlayingRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {}
      playerRef.current = null;
      return;
    }

    isEnabledRef.current = true;
    isPlayingRef.current = false;
    let disposed = false;

    const mountPlayer = () => {
      if (disposed || !hostRef.current || !window.YT?.Player) return;
      // Tạo node con sạch cho YT.Player để destroy() không gỡ mất ref của React
      hostRef.current.innerHTML = "";
      const targetEl = document.createElement("div");
      hostRef.current.appendChild(targetEl);

      const player = new window.YT.Player(targetEl, {
        width: 240,
        height: 135,
        videoId: YOUTUBE_VIDEO_ID,
        playerVars: {
          autoplay: 1,
          mute: 0,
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
              event.target.setVolume(DEFAULT_VOLUME);
              if (isEnabledRef.current) {
                event.target.unMute();
                event.target.playVideo();
              } else {
                event.target.mute();
                event.target.pauseVideo();
                isPlayingRef.current = false;
                setIsPlaying(false);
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
                isPlayingRef.current = false;
                setIsPlaying(false);
                return;
              }
              const mutedNow = Boolean(event.target.isMuted?.());
              if (mutedNow) {
                try {
                  event.target.unMute();
                  event.target.setVolume(DEFAULT_VOLUME);
                } catch {}
              }
              isPlayingRef.current = true;
              setIsPlaying(true);
            } else if (event.data === 0) {
              if (isEnabledRef.current) {
                try {
                  event.target.seekTo(0, true);
                  event.target.playVideo();
                } catch {}
              } else {
                isPlayingRef.current = false;
                setIsPlaying(false);
              }
            } else if (event.data === 2) {
              isPlayingRef.current = false;
              setIsPlaying(false);
            }
          },
          onError: () => {
            if (!disposed) {
              isPlayingRef.current = false;
              setIsPlaying(false);
            }
          },
        },
      });

      playerRef.current = player;
    };

    loadYouTubeIframeApi(mountPlayer);

    // Nếu trình duyệt chặn tự phát có tiếng trước tương tác đầu tiên, tự mở tiếng ngay cú chạm/click đầu tiên
    const unlockOnFirstGesture = (event: Event) => {
      if (disposed || !isEnabledRef.current) return;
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
        if ((state !== 1 && state !== 3) || mutedNow) {
          player.unMute();
          player.setVolume(DEFAULT_VOLUME);
          player.playVideo();
        }
      } catch {}
    };

    window.addEventListener("pointerdown", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("mousedown", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("touchstart", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("touchend", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("click", unlockOnFirstGesture, { capture: true, passive: true });
    window.addEventListener("keydown", unlockOnFirstGesture, { capture: true, passive: true });

    return () => {
      disposed = true;
      readyRef.current = false;
      isPlayingRef.current = false;
      window.removeEventListener("pointerdown", unlockOnFirstGesture, true);
      window.removeEventListener("mousedown", unlockOnFirstGesture, true);
      window.removeEventListener("touchstart", unlockOnFirstGesture, true);
      window.removeEventListener("touchend", unlockOnFirstGesture, true);
      window.removeEventListener("click", unlockOnFirstGesture, true);
      window.removeEventListener("keydown", unlockOnFirstGesture, true);
      try {
        playerRef.current?.destroy();
      } catch {}
      playerRef.current = null;
    };
  }, [isChristmas]);

  const handleToggle = () => {
    // Nếu đang mặc định bật nhưng trình duyệt chặn autoplay nên chưa phát tiếng -> bấm icon loa mở tiếng ngay
    if (isEnabledRef.current && !isPlayingRef.current) {
      startPlayback();
      return;
    }

    const nextEnabled = !isEnabledRef.current;
    isEnabledRef.current = nextEnabled;
    setIsEnabled(nextEnabled);

    if (!nextEnabled) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      try {
        playerRef.current?.mute();
        playerRef.current?.pauseVideo();
      } catch {}
      return;
    }

    startPlayback();
  };

  if (!isChristmas) return null;

  return (
    <div className={s.root}>
      <div ref={hostRef} className={s.hiddenHost} aria-hidden="true" />
      <button
        ref={toggleBtnRef}
        type="button"
        onClick={handleToggle}
        className={`${s.toggleBtn} ${isEnabled ? "" : s.muted}`}
        aria-label={isEnabled ? "Tắt nhạc nền Giáng Sinh" : "Bật nhạc nền Giáng Sinh"}
        aria-pressed={isEnabled}
        title={isEnabled ? "Đang bật nhạc Giáng Sinh — Bấm để tắt" : "Đang tắt nhạc Giáng Sinh — Bấm để bật"}
      >
        {isEnabled && !isPlaying && <span className={s.pulseRing} aria-hidden="true" />}
        {isEnabled ? <SpeakerOnIcon /> : <SpeakerOffIcon />}
        {isEnabled && isPlaying && <span className={s.waveDot} aria-hidden="true" />}
      </button>
    </div>
  );
}
