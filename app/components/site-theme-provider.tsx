"use client";

import {
  Suspense,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  isAdminRoutePath,
  normalizeSiteTheme,
  type SiteThemeId,
} from "@/lib/theme/site-theme-types";

interface SiteThemeContextValue {
  /** Theme đang hiển thị thực tế (luôn là "default" trên trang /admin) */
  theme: SiteThemeId;
  /** Theme đã lưu trong cấu hình hệ thống */
  savedTheme: SiteThemeId;
  /** Theme đang xem trước qua query param ?theme=... (nếu có) */
  previewTheme: SiteThemeId | null;
  isChristmas: boolean;
}

const defaultThemeContext: SiteThemeContextValue = {
  theme: "default",
  savedTheme: "default",
  previewTheme: null,
  isChristmas: false,
};

const SiteThemeContext = createContext<SiteThemeContextValue>(defaultThemeContext);

export function useSiteTheme(): SiteThemeContextValue {
  return useContext(SiteThemeContext);
}

function parsePreviewParam(raw: string | null): SiteThemeId | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "default" || normalized === "normal" || normalized === "standard") {
    return "default";
  }
  if (
    normalized === "christmas" ||
    normalized === "xmas" ||
    normalized === "noel" ||
    normalized === "giang-sinh"
  ) {
    return "christmas";
  }
  return null;
}

function readPreviewThemeFromWindow(): SiteThemeId | null {
  if (typeof window === "undefined") return null;
  try {
    return parsePreviewParam(new URLSearchParams(window.location.search).get("theme"));
  } catch {
    return null;
  }
}

function ThemeQuerySync({
  onChange,
}: {
  onChange: (next: SiteThemeId | null) => void;
}) {
  const searchParams = useSearchParams();
  const rawTheme = searchParams?.get("theme") ?? null;

  useEffect(() => {
    onChange(parsePreviewParam(rawTheme));
  }, [rawTheme, onChange]);

  return null;
}

export function SiteThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: SiteThemeId;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [savedTheme, setSavedTheme] = useState<SiteThemeId>(() =>
    normalizeSiteTheme(initialTheme, "default")
  );
  const [previewTheme, setPreviewTheme] = useState<SiteThemeId | null>(() =>
    readPreviewThemeFromWindow()
  );

  // Đồng bộ theme mới nhất từ server khi admin vừa chuyển theme (tránh chờ ISR 15 phút)
  useEffect(() => {
    let active = true;
    fetch("/api/theme", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || typeof data.activeTheme !== "string") return;
        const serverTheme = normalizeSiteTheme(data.activeTheme, initialTheme);
        setSavedTheme((prev) => (prev === serverTheme ? prev : serverTheme));
      })
      .catch(() => {
        // Keep initial SSR theme on offline/error
      });
    return () => {
      active = false;
    };
  }, [initialTheme]);

  // Lắng nghe sự kiện admin vừa đổi theme ngay trong cùng tab trình duyệt
  useEffect(() => {
    const onThemeUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ activeTheme?: SiteThemeId }>).detail;
      if (detail?.activeTheme) {
        setSavedTheme(normalizeSiteTheme(detail.activeTheme, "default"));
      }
    };
    window.addEventListener("dealhoan:theme-updated", onThemeUpdated);
    return () => window.removeEventListener("dealhoan:theme-updated", onThemeUpdated);
  }, []);

  const isAdmin = isAdminRoutePath(pathname);
  const effectiveTheme: SiteThemeId = isAdmin ? "default" : (previewTheme ?? savedTheme);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.siteTheme = effectiveTheme;
  }, [effectiveTheme]);

  const value = useMemo<SiteThemeContextValue>(
    () => ({
      theme: effectiveTheme,
      savedTheme,
      previewTheme,
      isChristmas: effectiveTheme === "christmas",
    }),
    [effectiveTheme, savedTheme, previewTheme]
  );

  return (
    <SiteThemeContext.Provider value={value}>
      <Suspense fallback={null}>
        <ThemeQuerySync onChange={setPreviewTheme} />
      </Suspense>
      {children}
    </SiteThemeContext.Provider>
  );
}
