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
 * Icon link nhẹ ở đầu ô dán link sản phẩm trong thẻ trắng Giáng Sinh.
 */
export function ChristmasInputLinkIcon() {
  const { isChristmas } = useSiteTheme();
  if (!isChristmas) return null;

  return (
    <svg
      className="xmas-input-link-icon"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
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
 * Mũi tên chấm cam cong nhẹ nối giữa 3 bước 3D trong theme Giáng Sinh.
 */
export function ChristmasDottedArrow() {
  return (
    <svg
      className="xmas-step-dotted-arrow"
      viewBox="0 0 46 20"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 14C13 6 29 5 40 10"
        stroke="#f4845f"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray="1.5 5.5"
      />
      <path
        d="M36.5 6.5L41.8 10.6L36 13.5"
        stroke="#f4845f"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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
  { left: "6%", size: 5, delay: "0s", duration: "13s", opacity: 0.78 },
  { left: "14%", size: 3.5, delay: "-4s", duration: "16s", opacity: 0.6 },
  { left: "23%", size: 6, delay: "-9s", duration: "14s", opacity: 0.7 },
  { left: "34%", size: 4, delay: "-2s", duration: "17s", opacity: 0.56 },
  { left: "45%", size: 5.5, delay: "-7s", duration: "15s", opacity: 0.68 },
  { left: "56%", size: 3.5, delay: "-11s", duration: "18s", opacity: 0.55 },
  { left: "67%", size: 5, delay: "-3s", duration: "13.5s", opacity: 0.72 },
  { left: "77%", size: 4, delay: "-8s", duration: "16.5s", opacity: 0.58 },
  { left: "86%", size: 6, delay: "-5s", duration: "14.5s", opacity: 0.74 },
  { left: "93%", size: 4, delay: "-12s", duration: "15.5s", opacity: 0.6 },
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
