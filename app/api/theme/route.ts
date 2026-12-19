import { NextResponse } from "next/server";
import { getSiteThemeSettings } from "@/lib/theme/site-theme";

export const dynamic = "force-dynamic";

/**
 * GET /api/theme
 * Trả về theme giao diện đang kích hoạt cho các màn hình người dùng (public, cached 15s trong bộ nhớ server).
 */
export async function GET() {
  try {
    const siteTheme = await getSiteThemeSettings();
    return NextResponse.json(
      {
        activeTheme: siteTheme.activeTheme,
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
      { activeTheme: "default", updatedAt: null },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } }
    );
  }
}
