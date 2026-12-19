import { NextResponse } from "next/server";
import {
  DEFAULT_SITE_MUSIC_SETTINGS,
  getSiteThemeSettings,
} from "@/lib/theme/site-theme";

export const dynamic = "force-dynamic";

/**
 * GET /api/theme
 * Trả về theme giao diện & cấu hình nhạc nền đang kích hoạt cho các màn hình người dùng.
 */
export async function GET() {
  try {
    const siteTheme = await getSiteThemeSettings();
    return NextResponse.json(
      {
        activeTheme: siteTheme.activeTheme,
        music: siteTheme.music,
        updatedAt: siteTheme.updatedAt ?? null,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=120, stale-while-revalidate=600",
        },
      }
    );
  } catch {
    return NextResponse.json(
      {
        activeTheme: "default",
        music: DEFAULT_SITE_MUSIC_SETTINGS,
        updatedAt: null,
      },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } }
    );
  }
}
