"use client";

import { useSiteTheme } from "./site-theme-provider";

/**
 * Mũ Ông già Noel nhỏ xinh ôm khít phía trên biểu tượng túi DealHoàn.
 * Dùng inline SVG nhẹ để giữ đúng số lượng thẻ <img> trong HeaderLogo & nét ở mọi DPI.
 */
export function SantaHatMark({ className = "xmas-santa-hat" }: { className?: string }) {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <svg
      className={className}
      viewBox="0 0 64 52"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="xmasHatRed" x1="12" y1="6" x2="48" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f02d30" />
          <stop offset="58%" stopColor="#d11920" />
          <stop offset="100%" stopColor="#9c0d16" />
        </linearGradient>
        <linearGradient id="xmasHatTrim" x1="6" y1="32" x2="54" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#eef2f6" />
        </linearGradient>
      </defs>
      {/* Thân mũ đỏ nghiêng ấm */}
      <path
        d="M10 34C12 17 24 6 39 7C47 7.6 54 13 55 21C51 18 44 17 40 21C38 23 41 29 44 33L10 34Z"
        fill="url(#xmasHatRed)"
      />
      <path
        d="M17 26C20 16 29 10.5 39 11.5C33 14 26 20 23 27L17 26Z"
        fill="#ff857c"
        opacity="0.38"
      />
      <circle cx="55.5" cy="21.5" r="6.4" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
      <rect
        x="6"
        y="30.5"
        width="42"
        height="11.5"
        rx="5.75"
        transform="rotate(-3 6 30.5)"
        fill="url(#xmasHatTrim)"
        stroke="#e2e8f0"
        strokeWidth="1"
      />
    </svg>
  );
}

/**
 * Bông tuyết trắng thanh mảnh trên thanh tiện ích xanh thông Noel.
 */
export function UtilitySnowflake() {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <svg
      className="xmas-utility-flake"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93 4.93 19.07" />
      <path d="m9 4 3 2 3-2M9 20l3-2 3 2M4 9l2 3-2 3M20 9l-2 3 2 3" />
    </svg>
  );
}

/**
 * Icon tròn Play màu cam ở đầu nút "Cách lấy link sản phẩm".
 */
export function ChristmasGuidePlayIcon() {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <svg
      className="xmas-guide-play-icon"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="10" stroke="#f04a1f" strokeWidth="1.8" fill="#fff7f3" />
      <path d="M10 8.8L15.4 12L10 15.2V8.8Z" fill="#f04a1f" />
    </svg>
  );
}

/**
 * Cành thông phủ tuyết kèm đèn vàng & quả châu đỏ trang trí 2 góc trên.
 */
export function ChristmasCornerBranches({
  variant = "hero",
}: {
  variant?: "hero" | "hub";
}) {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <div
      className={`xmas-corner-branches xmas-corner-${variant}`}
      aria-hidden="true"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/themes/christmas/pine-corner.webp"
        alt=""
        className="xmas-corner-branch xmas-corner-left"
        loading="eager"
        decoding="async"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/themes/christmas/pine-corner.webp"
        alt=""
        className="xmas-corner-branch xmas-corner-right"
        loading="eager"
        decoding="async"
      />
    </div>
  );
}

// Stable phases keep the first frame populated without random hydration differences.
const SNOW_PARTICLES = Array.from({ length: 32 }, (_, i) => {
  const size = 3 + ((i * 7) % 9) / 2;
  const duration = 19 - size + (i % 4);
  return {
    left: `${2 + ((i * 37) % 96)}%`,
    size,
    delay: `-${duration * (((i * 13) % 32) + 0.5) / 32}s`,
    duration: `${duration}s`,
    opacity: 0.44 + size * 0.06,
  };
});

/**
 * Tuyết rơi nhẹ nhàng trong khu vực Hero trang chủ (tự tắt khi prefers-reduced-motion).
 */
export function ChristmasSnowfall() {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <div className="xmas-snowfall" aria-hidden="true">
      {SNOW_PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="xmas-snowflake"
          style={{
            left: p.left,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: p.delay,
            animationDuration: p.duration,
            opacity: p.opacity,
          }}
        />
      ))}
    </div>
  );
}

/**
 * Trang trí cho thẻ trắng thống nhất trên Trang chủ:
 * - Dải tuyết 3D phủ tự nhiên dọc góc trên bên trái thẻ
 * - Người tuyết 3D tươi cười ôm mép trên bên phải thẻ
 * - Cụm hộp quà đỏ & xanh lá đặt gọn ở góc dưới bên phải thẻ
 */
export function ChristmasCalculatorDecor({ showGifts = true }: { showGifts?: boolean }) {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/themes/christmas/home/card-snow-cap.webp"
        alt=""
        aria-hidden="true"
        className="xmas-card-snow-cap"
        loading="eager"
        decoding="async"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/themes/christmas/home/snowman-peek.webp"
        alt=""
        aria-hidden="true"
        className="xmas-snowman-peek"
        loading="eager"
        decoding="async"
      />
      {showGifts && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/themes/christmas/home/card-gifts.webp"
          alt=""
          aria-hidden="true"
          className="xmas-card-gifts"
          loading="lazy"
          decoding="async"
        />
      )}
    </>
  );
}
