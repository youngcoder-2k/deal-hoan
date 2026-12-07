"use client";

import React, { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { PhoneCallIcon } from "@phosphor-icons/react/dist/csr/PhoneCall";
import { FacebookLogoIcon } from "@phosphor-icons/react/dist/csr/FacebookLogo";
import { SITE_CONTACT } from "@/lib/content/contact";

export default function ScrollToTop() {
  const pathname = usePathname();
  const [isVisible, setIsVisible] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);

  const isAdminRoute = pathname?.startsWith("/admin") ?? false;

  useEffect(() => {
    let ticking = false;

    const checkGuideOpen = () => {
      if (typeof document === "undefined") return false;
      const open = document.body.getAttribute("data-pwa-guide") === "open";
      setIsGuideOpen(open);
      return open;
    };

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const guideOpen = checkGuideOpen();
          setIsVisible(window.scrollY > 300 && !guideOpen);
          ticking = false;
        });
        ticking = true;
      }
    };

    // Theo dõi thuộc tính data-pwa-guide trên <body> để ẩn ngay khi modal mở
    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      observer = new MutationObserver(() => {
        checkGuideOpen();
      });
      observer.observe(document.body, { attributes: true, attributeFilter: ["data-pwa-guide"] });
    }

    const handleGuideEvent = () => checkGuideOpen();
    window.addEventListener("pwa-guide-change", handleGuideEvent);
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("pwa-guide-change", handleGuideEvent);
      if (observer) observer.disconnect();
    };
  }, []);

  const scrollToTop = () => {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  };

  // Không hiển thị nếu modal hướng dẫn cài đặt đang mở
  if (isGuideOpen) return null;

  return (
    <div className="floating-dock" role="region" aria-label="Tiện ích nhanh và liên hệ">
      <button
        type="button"
        onClick={scrollToTop}
        className={`scroll-to-top ${isVisible ? "visible" : ""}`}
        aria-label="Cuộn lên đầu trang"
        title="Cuộn lên đầu trang"
        tabIndex={isVisible ? 0 : -1}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="scroll-icon"
          aria-hidden="true"
        >
          <path d="M18 15l-6-6-6 6" />
        </svg>
      </button>

      {!isAdminRoute && (
        <>
          <a
            href={SITE_CONTACT.facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="floating-contact-btn floating-contact-facebook"
            aria-label={`Mở ${SITE_CONTACT.facebookLabel}`}
          >
            <FacebookLogoIcon size={22} weight="fill" aria-hidden="true" />
            <span className="floating-contact-tooltip">{SITE_CONTACT.facebookLabel}</span>
          </a>

          <a
            href={SITE_CONTACT.hotlineHref}
            className="floating-contact-btn floating-contact-hotline"
            aria-label={`Gọi Hotline ${SITE_CONTACT.hotlineDisplay}`}
          >
            <PhoneCallIcon size={21} weight="fill" aria-hidden="true" />
            <span className="floating-contact-tooltip">
              Hotline: {SITE_CONTACT.hotlineDisplay}
            </span>
          </a>
        </>
      )}
    </div>
  );
}
