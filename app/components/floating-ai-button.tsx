"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import s from "./floating-ai-button.module.css";

/**
 * Nút Trợ lý AI nổi ở góc dưới phải (tạm thay vị trí nút phát nhạc nền).
 * Tự ẩn trên /admin và chính trang /tro-ly-ai.
 */
export default function FloatingAiButton() {
  const pathname = usePathname();
  if (!pathname) return null;
  if (pathname.startsWith("/admin") || pathname.startsWith("/tro-ly-ai")) {
    return null;
  }

  return (
    <div className={`floating-ai-root ${s.root}`}>
      <Link
        href="/tro-ly-ai"
        className={s.aiBtn}
        aria-label="Mở Trợ lý AI DealHoàn"
        title="Trợ lý AI DealHoàn"
      >
        <span className={s.pulseRing} aria-hidden="true" />
        <span className={s.orbClip} aria-hidden="true">
          <span className={s.shimmer} />
        </span>
        <span className={s.iconWrap} aria-hidden="true">
          <SparkleIcon size={22} weight="fill" />
        </span>
        <span className={s.aiBadge} aria-hidden="true">
          AI
        </span>
      </Link>
    </div>
  );
}
