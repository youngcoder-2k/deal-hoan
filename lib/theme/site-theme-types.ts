export type SiteThemeId = "default" | "christmas";

export interface SiteThemeOption {
  id: SiteThemeId;
  name: string;
  badge: string;
  description: string;
  seasonNote: string;
  previewColors: readonly [string, string, string];
}

export interface SiteThemeSettings {
  activeTheme: SiteThemeId;
  updatedAt?: string;
  updatedBy?: string;
}

export const SITE_THEME_OPTIONS: readonly SiteThemeOption[] = [
  {
    id: "default",
    name: "Mặc định (DealHoàn)",
    badge: "Quanh năm",
    description:
      "Giao diện cam ấm tiêu chuẩn của DealHoàn — gọn nhẹ, quen thuộc cho các ngày thường sau mùa lễ hội.",
    seasonNote: "Dùng quanh năm · Bật lại ngay sau Giáng Sinh",
    previewColors: ["#ff5429", "#fff1e4", "#092d4b"],
  },
  {
    id: "christmas",
    name: "Giáng Sinh (Noel)",
    badge: "Theo mùa",
    description:
      "Thanh tiện ích xanh thông Noel, mũ Ông già Noel trên logo, tuyết rơi nhẹ, người tuyết, cây thông & hộp quà trên 6 màn hình khách hàng.",
    seasonNote: "Lưu sẵn lâu dài · Tái sử dụng mỗi mùa Giáng Sinh",
    previewColors: ["#0d5231", "#fde8db", "#fa4b23"],
  },
] as const;

export const VALID_SITE_THEMES: readonly SiteThemeId[] = ["default", "christmas"] as const;

export function normalizeSiteTheme(
  value: unknown,
  fallback: SiteThemeId = "christmas"
): SiteThemeId {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "default" || trimmed === "normal" || trimmed === "standard") {
    return "default";
  }
  if (trimmed === "christmas" || trimmed === "xmas" || trimmed === "noel" || trimmed === "giang-sinh") {
    return "christmas";
  }
  return fallback;
}

export const DEFAULT_ACTIVE_THEME: SiteThemeId = normalizeSiteTheme(
  process.env.NEXT_PUBLIC_SITE_THEME,
  "christmas"
);

export const DEFAULT_SITE_THEME_SETTINGS: SiteThemeSettings = {
  activeTheme: DEFAULT_ACTIVE_THEME,
  updatedBy: "system",
};

export function normalizeSiteThemeSettings(
  raw?: Partial<SiteThemeSettings> | null
): SiteThemeSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SITE_THEME_SETTINGS };
  }
  return {
    activeTheme: normalizeSiteTheme(raw.activeTheme, DEFAULT_ACTIVE_THEME),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : undefined,
  };
}

export function isAdminRoutePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/admin" || pathname.startsWith("/admin/");
}
