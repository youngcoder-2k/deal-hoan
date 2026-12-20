"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSiteTheme } from "./site-theme-provider";
import {
  DEFAULT_SITE_MUSIC_TRACKS,
  isSafeAudioUrl,
  type SiteMusicPlayMode,
} from "@/lib/theme/site-theme-types";
import s from "./christmas-music-player.module.css";

export const CHRISTMAS_AUDIO_TRACKS = DEFAULT_SITE_MUSIC_TRACKS.map((t) => t.url);
// Tạm thời ẩn nút phát nhạc & tắt tự động phát để thay bằng nút Trợ lý AI nổi
const MUSIC_PLAYER_TEMPORARILY_HIDDEN = true;

/**
 * Chọn ngẫu nhiên 1 chỉ số bài hát trong danh sách [0, trackCount - 1].
 */
export function pickRandomTrackIndex(trackCount: number, rng: () => number = Math.random): number {
  if (trackCount <= 1) return 0;
  const raw = Math.floor(rng() * trackCount);
  return Math.max(0, Math.min(trackCount - 1, raw));
}

/**
 * Chọn bài hát tiếp theo theo chế độ phát:
 * - "sequential": chạy nối tiếp vòng tròn (0 -> 1 -> 2 -> 0)
 * - "random": chọn ngẫu nhiên bài KHÁC bài hiện tại (khi danh sách có >= 2 bài)
 */
export function pickNextTrackIndex(
  currentIndex: number,
  trackCount: number,
  playMode: SiteMusicPlayMode = "random",
  rng: () => number = Math.random
): number {
  if (trackCount <= 1) return 0;
  const safeCurrent = ((currentIndex % trackCount) + trackCount) % trackCount;
  if (playMode === "sequential") {
    return (safeCurrent + 1) % trackCount;
  }
  const offset = 1 + Math.floor(rng() * (trackCount - 1));
  const safeOffset = Math.max(1, Math.min(trackCount - 1, offset));
  return (safeCurrent + safeOffset) % trackCount;
}

/**
 * Alias tương thích ngược cho chế độ random không lặp liền kề.
 */
export function pickNextRandomTrackIndex(
  currentIndex: number,
  trackCount: number,
  rng: () => number = Math.random
): number {
  return pickNextTrackIndex(currentIndex, trackCount, "random", rng);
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
 * Phát nhạc nền trực tiếp bằng thẻ <audio> theo cấu hình danh sách bài hát từ Admin
 * (hỗ trợ phát ngẫu nhiên hoặc theo thứ tự, tùy chỉnh âm lượng, bật/tắt & upload MP3).
 * Luôn tự tắt trên /admin; mặc định chỉ kích hoạt khi giao diện Giáng Sinh đang bật (hoặc mọi giao diện nếu Admin chọn).
 */
export default function ChristmasMusicPlayer() {
  const { isChristmas, isAdminRoute, music } = useSiteTheme();

  const activeTracks = useMemo(
    () => (music?.tracks || []).filter((t) => t.enabled && isSafeAudioUrl(t.url)),
    [music?.tracks]
  );
  const tracksSignature = useMemo(
    () => activeTracks.map((t) => t.url).join("\n"),
    [activeTracks]
  );

  const shouldRenderPlayer =
    !MUSIC_PLAYER_TEMPORARILY_HIDDEN &&
    !isAdminRoute &&
    Boolean(music?.enabled) &&
    activeTracks.length > 0 &&
    (music.scope === "all" || isChristmas);

  const audioRef = useRef<HTMLAudioElement>(null);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const isEnabledRef = useRef(true);
  const isAudibleRef = useRef(false);
  const trackIndexRef = useRef(0);
  const activeTracksRef = useRef(activeTracks);
  const playModeRef = useRef<SiteMusicPlayMode>(music?.playMode || "random");
  const volumeRef = useRef<number>(
    Math.max(0.05, Math.min(1, Number(music?.volume ?? 0.35) || 0.35))
  );

  const [isEnabled, setIsEnabled] = useState(true);
  const [isAudible, setIsAudible] = useState(false);
  const [currentTrackTitle, setCurrentTrackTitle] = useState<string>("");

  useEffect(() => {
    activeTracksRef.current = activeTracks;
  }, [activeTracks]);

  useEffect(() => {
    playModeRef.current = music?.playMode === "sequential" ? "sequential" : "random";
  }, [music?.playMode]);

  useEffect(() => {
    const nextVol = Math.max(0.05, Math.min(1, Number(music?.volume ?? 0.35) || 0.35));
    volumeRef.current = nextVol;
    if (audioRef.current) {
      audioRef.current.volume = nextVol;
    }
  }, [music?.volume]);

  const attemptPlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !isEnabledRef.current) return;
    audio.muted = false;
    audio.volume = volumeRef.current;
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
    if (!shouldRenderPlayer) {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
      isAudibleRef.current = false;
      return;
    }

    const audio = audioRef.current;
    const tracks = activeTracksRef.current;
    if (!audio || tracks.length === 0) return;

    isEnabledRef.current = true;
    audio.muted = false;
    audio.volume = volumeRef.current;

    // Chọn bài mở đầu trên client (SSR luôn render bài 0 để không lệch hydration)
    const startIndex =
      playModeRef.current === "sequential" ? 0 : pickRandomTrackIndex(tracks.length);
    trackIndexRef.current = startIndex;
    const startTrack = tracks[startIndex];
    queueMicrotask(() => setCurrentTrackTitle(startTrack.title));

    if (audio.getAttribute("src") !== startTrack.url) {
      audio.src = startTrack.url;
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
      const currentList = activeTracksRef.current;
      if (currentList.length === 0) return;
      const nextIndex = pickNextTrackIndex(
        trackIndexRef.current,
        currentList.length,
        playModeRef.current
      );
      trackIndexRef.current = nextIndex;
      const nextTrack = currentList[nextIndex];
      setCurrentTrackTitle(nextTrack.title);
      audio.src = nextTrack.url;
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
      if (activeTracksRef.current.length <= 1) return;
      switchToNextTrack();
    };

    const handleError = () => {
      if (disposed || !isEnabledRef.current) return;
      if (errorRetries >= activeTracksRef.current.length - 1) return;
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

    // Thử tự phát ngay khi vào trang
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
  }, [shouldRenderPlayer, tracksSignature, attemptPlay]);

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

  if (!shouldRenderPlayer) return null;

  const isWaitingUnlock = isEnabled && !isAudible;
  const btnClassName = [
    s.toggleBtn,
    !isEnabled ? s.muted : isAudible ? s.playing : s.attention,
  ].join(" ");
  const activeTitle = currentTrackTitle || activeTracks[0]?.title || "Nhạc nền Giáng Sinh";

  return (
    <div className={`christmas-music-root ${s.root}`}>
      <audio
        ref={audioRef}
        src={activeTracks[0].url}
        autoPlay
        loop={activeTracks.length <= 1}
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
        title={
          isEnabled
            ? `Đang bật: ${activeTitle} — Bấm để tắt`
            : `Đang tắt nhạc nền (${activeTitle}) — Bấm để bật`
        }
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
