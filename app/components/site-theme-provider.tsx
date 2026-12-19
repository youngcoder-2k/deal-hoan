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
  DEFAULT_SITE_MUSIC_SETTINGS,
  isAdminRoutePath,
  normalizeSiteMusicSettings,
  normalizeSiteTheme,
  type SiteMusicSettings,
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
  isAdminRoute: boolean;
  /** Cấu hình nhạc nền tùy chỉnh từ Admin */
  music: SiteMusicSettings;
}

const defaultThemeContext: SiteThemeContextValue = {
  theme: "default",
  savedTheme: "default",
  previewTheme: null,
  isChristmas: false,
  isAdminRoute: false,
  music: DEFAULT_SITE_MUSIC_SETTINGS,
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
  initialMusic,
  children,
}: {
  initialTheme: SiteThemeId;
  initialMusic?: SiteMusicSettings;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [savedTheme, setSavedTheme] = useState<SiteThemeId>(() =>
    normalizeSiteTheme(initialTheme, "default")
  );
  const [music, setMusic] = useState<SiteMusicSettings>(() =>
    normalizeSiteMusicSettings(initialMusic)
  );
  // Khởi tạo null để khớp 100% SSR HTML khi hydrate, sau đó ThemeQuerySync áp dụng ?theme= ngay lập tức
  const [previewTheme, setPreviewTheme] = useState<SiteThemeId | null>(null);

  // Đồng bộ theme & nhạc nền mới nhất từ CDN edge cache khi admin vừa cập nhật
  useEffect(() => {
    let active = true;
    fetch("/api/theme")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (typeof data.activeTheme === "string") {
          const serverTheme = normalizeSiteTheme(data.activeTheme, initialTheme);
          setSavedTheme((prev) => (prev === serverTheme ? prev : serverTheme));
        }
        if (data.music && typeof data.music === "object") {
          const nextMusic = normalizeSiteMusicSettings(data.music);
          const nextJson = JSON.stringify(nextMusic);
          setMusic((prev) => (JSON.stringify(prev) === nextJson ? prev : nextMusic));
        }
      })
      .catch(() => {
        // Keep initial SSR theme on offline/error
      });
    return () => {
      active = false;
    };
  }, [initialTheme]);

  // Lắng nghe sự kiện admin vừa đổi theme hoặc nhạc nền ngay trong cùng tab trình duyệt
  useEffect(() => {
    const onThemeUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          activeTheme?: SiteThemeId;
          music?: SiteMusicSettings;
        }>
      ).detail;
      if (detail?.activeTheme) {
        setSavedTheme(normalizeSiteTheme(detail.activeTheme, "default"));
      }
      if (detail?.music) {
        setMusic(normalizeSiteMusicSettings(detail.music));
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
      isAdminRoute: isAdmin,
      music,
    }),
    [effectiveTheme, savedTheme, previewTheme, isAdmin, music]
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
