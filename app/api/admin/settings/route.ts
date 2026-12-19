import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { checkAdminApiAuth } from "@/lib/auth/admin-server";
import {
  getBoosterSettings,
  updateBoosterSettings,
  CashbackBoosterSettings,
} from "@/lib/deals/cashback-booster";
import { getReferralSettings, updateReferralSettings } from "@/lib/referral/config";
import type { ReferralSettings } from "@/lib/referral/types";
import {
  getSiteThemeSettings,
  normalizeSiteTheme,
  updateSiteThemeSettings,
  type SiteMusicSettings,
} from "@/lib/theme/site-theme";
import { logAuditEvent } from "@/lib/audit/logger";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/settings
 * Lấy cấu hình tỷ lệ hoàn tiền, chương trình giới thiệu & giao diện theo mùa hiện tại (Chỉ dành cho Admin)
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Không có quyền truy cập. Chỉ quản trị viên mới có thể xem cấu hình." },
        { status: 403 }
      );
    }

    const [settings, referralSettings, siteTheme] = await Promise.all([
      getBoosterSettings({ forceRefresh: true }),
      getReferralSettings({ forceRefresh: true }),
      getSiteThemeSettings({ forceRefresh: true }),
    ]);

    return NextResponse.json({
      success: true,
      settings,
      referralSettings,
      siteTheme,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/admin/settings
 * Cập nhật cấu hình tỷ lệ hoàn tiền, chương trình giới thiệu và/hoặc giao diện theo mùa (Chỉ dành cho Admin)
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await checkAdminApiAuth(request);
    if (!auth.isAuthorized) {
      return NextResponse.json(
        { error: "Không có quyền truy cập. Chỉ quản trị viên mới có thể chỉnh sửa cấu hình." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const userEmail = auth.user?.email || "admin";

    let userCashbackPercent: number | undefined = undefined;
    if (typeof body.userCashbackPercent === "number" && !isNaN(body.userCashbackPercent)) {
      userCashbackPercent = Math.max(50.0, Math.min(98.0, Number(body.userCashbackPercent.toFixed(1))));
    } else if (typeof body.safetyMarginPercent === "number" && !isNaN(body.safetyMarginPercent)) {
      userCashbackPercent = Math.max(50.0, Math.min(98.0, Number((100 - body.safetyMarginPercent).toFixed(1))));
    }

    const rawThemeInput =
      typeof body.siteTheme === "string"
        ? body.siteTheme
        : body.siteTheme && typeof body.siteTheme === "object" && typeof body.siteTheme.activeTheme === "string"
          ? body.siteTheme.activeTheme
          : typeof body.activeTheme === "string"
            ? body.activeTheme
            : undefined;

    const rawMusicInput: Partial<SiteMusicSettings> | undefined =
      body.siteMusic && typeof body.siteMusic === "object"
        ? (body.siteMusic as Partial<SiteMusicSettings>)
        : body.siteTheme && typeof body.siteTheme === "object" && body.siteTheme.music && typeof body.siteTheme.music === "object"
          ? (body.siteTheme.music as Partial<SiteMusicSettings>)
          : undefined;

    const updatedBooster =
      userCashbackPercent !== undefined
        ? await updateBoosterSettings(
            {
              userCashbackPercent,
              safetyMarginPercent: Number((100 - userCashbackPercent).toFixed(1)),
            } as Partial<CashbackBoosterSettings>,
            userEmail
          )
        : await getBoosterSettings();

    const updatedReferral =
      body.referralSettings && typeof body.referralSettings === "object"
        ? await updateReferralSettings(body.referralSettings as Partial<ReferralSettings>, userEmail)
        : await getReferralSettings();

    const updatedTheme =
      rawThemeInput !== undefined || rawMusicInput !== undefined
        ? await updateSiteThemeSettings(
            {
              ...(rawThemeInput !== undefined ? { activeTheme: normalizeSiteTheme(rawThemeInput) } : {}),
              ...(rawMusicInput !== undefined ? { music: rawMusicInput } : {}),
            },
            userEmail
          )
        : await getSiteThemeSettings();

    if (rawThemeInput !== undefined || rawMusicInput !== undefined) {
      try {
        revalidatePath("/", "layout");
        revalidatePath("/");
        revalidatePath("/san-deal");
        revalidatePath("/ma-giam-gia");
      } catch {
        // Ignore if called outside Next request cache context (e.g. unit tests)
      }
    }

    const summaryParts: string[] = [];
    if (userCashbackPercent !== undefined) {
      summaryParts.push(`tỷ lệ hoàn tiền ${userCashbackPercent}%`);
    }
    if (body.referralSettings && typeof body.referralSettings === "object") {
      summaryParts.push("chương trình giới thiệu");
    }
    if (rawThemeInput !== undefined) {
      summaryParts.push(`giao diện ${updatedTheme.activeTheme}`);
    }
    if (rawMusicInput !== undefined) {
      summaryParts.push(
        `nhạc nền (${updatedTheme.music.enabled ? "bật" : "tắt"}, ${updatedTheme.music.tracks.filter((t) => t.enabled).length}/${updatedTheme.music.tracks.length} bài)`
      );
    }

    void logAuditEvent({
      category: "settings",
      action: "admin_update_settings",
      status: "success",
      actorType: "admin",
      actorId: userEmail,
      targetType: "settings",
      targetId: "app_settings",
      summary:
        summaryParts.length > 0
          ? `Cập nhật ${summaryParts.join(", ")}`
          : "Cập nhật cấu hình hệ thống",
      metadata: {
        userCashbackPercent: updatedBooster.userCashbackPercent,
        safetyMarginPercent: updatedBooster.safetyMarginPercent,
        referralUpdated: Boolean(body.referralSettings && typeof body.referralSettings === "object"),
        siteTheme: updatedTheme.activeTheme,
        musicUpdated: rawMusicInput !== undefined,
        musicTrackCount: updatedTheme.music.tracks.length,
        musicPlayMode: updatedTheme.music.playMode,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Đã lưu cấu hình hệ thống thành công.",
      settings: updatedBooster,
      referralSettings: updatedReferral,
      siteTheme: updatedTheme,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
