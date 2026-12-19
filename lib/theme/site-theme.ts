import fs from "fs";
import path from "path";
import { revalidateTag, unstable_cache } from "next/cache";
import { getSupabaseServiceClient } from "@/lib/supabase/service";
import {
  DEFAULT_SITE_THEME_SETTINGS,
  normalizeSiteMusicSettings,
  normalizeSiteTheme,
  normalizeSiteThemeSettings,
  type SiteMusicSettings,
  type SiteThemeId,
  type SiteThemeSettings,
} from "./site-theme-types";

export {
  DEFAULT_ACTIVE_THEME,
  DEFAULT_SITE_MUSIC_SETTINGS,
  DEFAULT_SITE_MUSIC_TRACKS,
  DEFAULT_SITE_THEME_SETTINGS,
  SITE_THEME_OPTIONS,
  VALID_SITE_THEMES,
  isAdminRoutePath,
  isSafeAudioUrl,
  normalizeSiteMusicSettings,
  normalizeSiteMusicTracks,
  normalizeSiteTheme,
  normalizeSiteThemeSettings,
  type SiteMusicPlayMode,
  type SiteMusicScope,
  type SiteMusicSettings,
  type SiteMusicTrack,
  type SiteThemeId,
  type SiteThemeOption,
  type SiteThemeSettings,
} from "./site-theme-types";

const SETTINGS_ROW_ID = "site_theme";
const SETTINGS_FILE_PATH = path.join(process.cwd(), "data", "site-theme.json");
const DB_CACHE_TTL_MS = 10 * 60_000; // 10 minutes (revalidated immediately on admin change)

let cachedThemeSettings: SiteThemeSettings = normalizeSiteThemeSettings(DEFAULT_SITE_THEME_SETTINGS);
let isInitialized = false;
let lastDbLoadedAt = 0;

async function fetchThemeRowFromSupabase(): Promise<SiteThemeSettings | null> {
  const db = getSupabaseServiceClient();
  if (!db) return null;
  try {
    const { data, error } = await db
      .from("app_settings")
      .select("settings, updated_at, updated_by")
      .eq("id", SETTINGS_ROW_ID)
      .maybeSingle();

    if (!error && data?.settings) {
      const raw = data.settings as Partial<SiteThemeSettings>;
      return normalizeSiteThemeSettings({
        ...raw,
        updatedAt: data.updated_at || raw.updatedAt,
        updatedBy: data.updated_by || raw.updatedBy,
      });
    }
  } catch {
    // Fallback to local file if app_settings isn't available yet
  }
  return null;
}

const readCachedThemeFromSupabase = unstable_cache(
  fetchThemeRowFromSupabase,
  ["site-theme-settings-v2"],
  { revalidate: 600, tags: ["site-theme"] }
);

function loadThemeFromFile(): SiteThemeSettings {
  try {
    if (fs.existsSync(SETTINGS_FILE_PATH)) {
      const raw = fs.readFileSync(SETTINGS_FILE_PATH, "utf-8");
      const parsed = JSON.parse(raw) as Partial<SiteThemeSettings>;
      return normalizeSiteThemeSettings(parsed);
    }
  } catch (err) {
    console.warn("Failed to read data/site-theme.json, using default theme:", err);
  }
  return normalizeSiteThemeSettings(DEFAULT_SITE_THEME_SETTINGS);
}

function saveThemeToFile(settings: SiteThemeSettings): void {
  try {
    const dir = path.dirname(SETTINGS_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify(settings, null, 2), "utf-8");
  } catch (err) {
    console.warn("Failed to write data/site-theme.json:", err);
  }
}

export function getSiteThemeSettingsSync(): SiteThemeSettings {
  if (!isInitialized) {
    cachedThemeSettings = loadThemeFromFile();
    isInitialized = true;
  }
  return cachedThemeSettings;
}

export async function getSiteThemeSettings(
  options: { forceRefresh?: boolean } = {}
): Promise<SiteThemeSettings> {
  const now = Date.now();
  if (
    !options.forceRefresh &&
    isInitialized &&
    lastDbLoadedAt > 0 &&
    now - lastDbLoadedAt < DB_CACHE_TTL_MS
  ) {
    return cachedThemeSettings;
  }

  let fromDb: SiteThemeSettings | null = null;
  if (options.forceRefresh) {
    fromDb = await fetchThemeRowFromSupabase();
  } else {
    try {
      fromDb = await readCachedThemeFromSupabase();
    } catch {
      fromDb = await fetchThemeRowFromSupabase();
    }
  }

  if (fromDb) {
    cachedThemeSettings = fromDb;
    isInitialized = true;
    lastDbLoadedAt = now;
    return fromDb;
  }

  const local = getSiteThemeSettingsSync();
  lastDbLoadedAt = now;
  return local;
}

export type SiteThemeUpdatePatch =
  | SiteThemeId
  | {
      activeTheme?: SiteThemeId;
      music?: Partial<SiteMusicSettings>;
    };

export async function updateSiteThemeSettings(
  patch: SiteThemeUpdatePatch,
  updatedBy = "admin"
): Promise<SiteThemeSettings> {
  const current = await getSiteThemeSettings({ forceRefresh: true }).catch(() =>
    getSiteThemeSettingsSync()
  );

  const nextTheme: SiteThemeId =
    typeof patch === "string"
      ? normalizeSiteTheme(patch, current.activeTheme)
      : patch.activeTheme !== undefined
        ? normalizeSiteTheme(patch.activeTheme, current.activeTheme)
        : current.activeTheme;

  const nextMusic: SiteMusicSettings =
    typeof patch === "object" && patch.music !== undefined
      ? normalizeSiteMusicSettings({
          ...current.music,
          ...patch.music,
          tracks: patch.music.tracks !== undefined ? patch.music.tracks : current.music.tracks,
        })
      : normalizeSiteMusicSettings(current.music);

  const next: SiteThemeSettings = {
    activeTheme: nextTheme,
    music: nextMusic,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };

  const db = getSupabaseServiceClient();
  if (db) {
    try {
      const { error } = await db.from("app_settings").upsert(
        {
          id: SETTINGS_ROW_ID,
          settings: next,
          updated_by: updatedBy,
          updated_at: next.updatedAt,
        },
        { onConflict: "id" }
      );
      if (error) {
        console.warn("Failed to upsert site_theme to app_settings:", error.message);
      }
    } catch (err) {
      console.warn("Failed to persist site_theme to app_settings:", err);
    }
  }

  cachedThemeSettings = next;
  isInitialized = true;
  lastDbLoadedAt = Date.now();
  saveThemeToFile(next);
  try {
    revalidateTag("site-theme", { expire: 0 });
  } catch {}

  return next;
}
