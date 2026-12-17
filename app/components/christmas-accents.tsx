"use client";

import { useSiteTheme } from "./site-theme-provider";

/**
 * Mũ Ông già Noel nhỏ xinh gắn nghiêng trên góc trái biểu tượng túi DealHoàn.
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
        <linearGradient id="xmasHatRed" x1="12" y1="6" x2="46" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ef2b2d" />
          <stop offset="60%" stopColor="#d11920" />
          <stop offset="100%" stopColor="#9e0e16" />
        </linearGradient>
        <linearGradient id="xmasHatTrim" x1="6" y1="32" x2="54" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#eef2f6" />
        </linearGradient>
      </defs>
      {/* Thân mũ đỏ nghiêng */}
      <path
        d="M11 35C12 18 24 6 39 7C47 7.6 54 13 55 21C51 18 44 17 40 21C38 23 41 29 44 33L11 35Z"
        fill="url(#xmasHatRed)"
      />
      {/* Điểm sáng mềm trên nếp mũ */}
      <path
        d="M18 27C21 17 29 11 39 11.5C33 14 26 20 23 28L18 27Z"
        fill="#ff7b72"
        opacity="0.38"
      />
      {/* Quả bông tròn trắng rũ bên phải */}
      <circle cx="55.5" cy="21.5" r="6.2" fill="#ffffff" stroke="#e5e9f0" strokeWidth="1" />
      {/* Viền lông trắng bồng bềnh */}
      <rect
        x="6.5"
        y="31"
        width="41"
        height="11.5"
        rx="5.75"
        transform="rotate(-4 6.5 31)"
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

const SNOW_PARTICLES = [
  { left: "6%", size: 5, delay: "0s", duration: "13s", opacity: 0.72 },
  { left: "14%", size: 3.5, delay: "-4s", duration: "16s", opacity: 0.55 },
  { left: "23%", size: 6, delay: "-9s", duration: "14s", opacity: 0.65 },
  { left: "34%", size: 4, delay: "-2s", duration: "17s", opacity: 0.5 },
  { left: "45%", size: 5.5, delay: "-7s", duration: "15s", opacity: 0.62 },
  { left: "56%", size: 3.5, delay: "-11s", duration: "18s", opacity: 0.48 },
  { left: "67%", size: 5, delay: "-3s", duration: "13.5s", opacity: 0.68 },
  { left: "77%", size: 4, delay: "-8s", duration: "16.5s", opacity: 0.52 },
  { left: "86%", size: 6, delay: "-5s", duration: "14.5s", opacity: 0.7 },
  { left: "93%", size: 4, delay: "-12s", duration: "15.5s", opacity: 0.56 },
] as const;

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
 * Trang trí cho khung tính hoàn tiền trên Trang chủ:
 * - Lớp tuyết phủ mềm trên viền trái phía trên thẻ
 * - Người tuyết 3D tươi cười ló đầu phía trên bên phải
 * - Cụm hộp quà đỏ & xanh lá đặt gọn ở góc dưới bên phải
 */
export function ChristmasCalculatorDecor({ showGifts = true }: { showGifts?: boolean }) {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <>
      <div className="xmas-card-snow-cap" aria-hidden="true" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/themes/christmas/snowman-peek.webp"
        alt=""
        aria-hidden="true"
        className="xmas-snowman-peek"
        loading="eager"
        decoding="async"
      />
      {showGifts && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/themes/christmas/card-gifts.webp"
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
