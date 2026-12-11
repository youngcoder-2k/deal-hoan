"use client";

import React, { useState, useEffect } from "react";

function scrollPageToTopInstant() {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch {
    window.scrollTo(0, 0);
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function isReloadNavigation(): boolean {
  const entry = performance.getEntriesByType?.("navigation")?.[0] as
    | PerformanceNavigationTiming
    | undefined;
  return entry?.type === "reload";
}

export default function ScrollToTop() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }

    const resetIfDefault = () => {
      const reload = isReloadNavigation();
      if (!window.location.hash || reload) {
        if (reload && window.location.hash) {
          window.history.replaceState(
            null,
            "",
            window.location.pathname + window.location.search
          );
        }
        scrollPageToTopInstant();
      }
    };

    resetIfDefault();
    const rafId = window.requestAnimationFrame(resetIfDefault);

    const handlePageShow = () => {
      resetIfDefault();
    };

    const handleLoad = () => {
      resetIfDefault();
    };

    const handlePageHide = () => {
      scrollPageToTopInstant();
    };

    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("load", handleLoad);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("load", handleLoad);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          setIsVisible(window.scrollY > 300);
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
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

  return (
    <div className="floating-dock" role="region" aria-label="Cuộn lên đầu trang">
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
    </div>
  );
}
