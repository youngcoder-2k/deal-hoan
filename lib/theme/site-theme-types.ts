export type SiteThemeId = "default" | "christmas";

export type SiteMusicPlayMode = "random" | "sequential";
export type SiteMusicScope = "christmas" | "all";

export interface SiteMusicTrack {
  id: string;
  title: string;
  url: string;
  enabled: boolean;
  builtIn?: boolean;
}

export interface SiteMusicSettings {
  enabled: boolean;
  scope: SiteMusicScope;
  playMode: SiteMusicPlayMode;
  volume: number;
  tracks: SiteMusicTrack[];
}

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
  music: SiteMusicSettings;
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_SITE_MUSIC_TRACKS: readonly SiteMusicTrack[] = [
  {
    id: "builtin-christmas-bg",
    title: "Nhạc Giáng Sinh mặc định",
    url: "/audio/christmas-bg.mp3",
    enabled: true,
    builtIn: true,
  },
  {
    id: "builtin-last-christmas",
    title: "Last Christmas — Wham!",
    url: "/audio/christmas-last-christmas.mp3",
    enabled: true,
    builtIn: true,
  },
] as const;

export const DEFAULT_SITE_MUSIC_SETTINGS: SiteMusicSettings = {
  enabled: false,
  scope: "christmas",
  playMode: "random",
  volume: 0.35,
  tracks: DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t })),
};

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

export function isSafeAudioUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000 || /[\s\u0000-\u001f]/.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith("/audio/")) {
    return !trimmed.includes("..") && !trimmed.includes("\\");
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\.|^\[::1\]/.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function normalizeSiteMusicTracks(rawTracks: unknown): SiteMusicTrack[] {
  if (!Array.isArray(rawTracks)) {
    return DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t }));
  }

  const seenUrls = new Set<string>();
  const cleaned: SiteMusicTrack[] = [];

  for (let i = 0; i < rawTracks.length && cleaned.length < 25; i++) {
    const item = rawTracks[i];
    if (!item || typeof item !== "object") continue;
    const rec = item as Partial<SiteMusicTrack>;
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!isSafeAudioUrl(url)) continue;

    const urlKey = url.toLowerCase();
    if (seenUrls.has(urlKey)) continue;
    seenUrls.add(urlKey);

    const rawId = typeof rec.id === "string" ? rec.id.trim() : "";
    const id =
      rawId && /^[a-zA-Z0-9_-]{2,80}$/.test(rawId)
        ? rawId
        : `track-${i + 1}-${Math.abs(
            Array.from(url).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7)
          ).toString(36)}`;

    const rawTitle = typeof rec.title === "string" ? rec.title.trim() : "";
    const fallbackName = decodeURIComponent(
      (url.split("/").pop() || `Bài hát ${cleaned.length + 1}`).split("?")[0]
    )
      .replace(/\.[a-z0-9]{2,5}$/i, "")
      .replace(/[-_]+/g, " ")
      .trim();

    const builtIn =
      rec.builtIn === true ||
      DEFAULT_SITE_MUSIC_TRACKS.some((b) => b.url.toLowerCase() === urlKey);

    cleaned.push({
      id,
      title: (rawTitle || fallbackName || `Bài hát ${cleaned.length + 1}`).slice(0, 100),
      url,
      enabled: rec.enabled !== false,
      builtIn,
    });
  }

  return cleaned;
}

export function normalizeSiteMusicSettings(
  raw?: Partial<SiteMusicSettings> | null
): SiteMusicSettings {
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_SITE_MUSIC_SETTINGS,
      tracks: DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t })),
    };
  }

  const rawVol = Number(raw.volume);
  const volume = Number.isFinite(rawVol)
    ? Math.max(0.05, Math.min(1, Number(rawVol.toFixed(2))))
    : DEFAULT_SITE_MUSIC_SETTINGS.volume;

  const playMode: SiteMusicPlayMode =
    raw.playMode === "sequential" ? "sequential" : "random";

  const scope: SiteMusicScope = raw.scope === "all" ? "all" : "christmas";

  const tracks = Array.isArray(raw.tracks)
    ? normalizeSiteMusicTracks(raw.tracks)
    : DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t }));

  return {
    enabled: raw.enabled !== false,
    scope,
    playMode,
    volume,
    tracks,
  };
}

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
  music: {
    ...DEFAULT_SITE_MUSIC_SETTINGS,
    tracks: DEFAULT_SITE_MUSIC_TRACKS.map((t) => ({ ...t })),
  },
  updatedBy: "system",
};

export function normalizeSiteThemeSettings(
  raw?: Partial<SiteThemeSettings> | null
): SiteThemeSettings {
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_SITE_THEME_SETTINGS,
      music: normalizeSiteMusicSettings(null),
    };
  }
  return {
    activeTheme: normalizeSiteTheme(raw.activeTheme, DEFAULT_ACTIVE_THEME),
    music: normalizeSiteMusicSettings(raw.music),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : undefined,
  };
}

export function isAdminRoutePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/admin" || pathname.startsWith("/admin/");
}
