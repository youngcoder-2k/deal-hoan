import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron/auth";
import {
  getFacebookAutoPostSettings,
  publishFacebookVoucherPost,
  shouldTriggerScheduledPost,
} from "@/lib/social/facebook-autopost";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handleFacebookAutoPostCron(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { error: "Unauthorized cron execution" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const force = request.nextUrl.searchParams.get("force") === "1";
  const settings = await getFacebookAutoPostSettings();
  const check = shouldTriggerScheduledPost(settings);

  if (!force && !check.shouldPost) {
    return NextResponse.json(
      {
        skipped: true,
        reason: check.reason,
        slotKey: check.slotKey,
        vnHour: check.vnHour,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!settings.pageId || !settings.accessToken) {
    return NextResponse.json(
      { skipped: true, reason: "missing_credentials" },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await publishFacebookVoucherPost({
    settings,
    slotKey: check.slotKey,
    actorType: "cron",
    actorId: "facebook_auto_post_cron",
  });

  return NextResponse.json(
    {
      skipped: false,
      success: result.success,
      slotKey: check.slotKey,
      postId: result.postId || null,
      commentId: result.commentId || null,
      permalinkUrl: result.permalinkUrl || null,
      error: result.error || null,
    },
    {
      status: result.success ? 200 : 500,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function GET(request: NextRequest) {
  return handleFacebookAutoPostCron(request);
}

export async function POST(request: NextRequest) {
  return handleFacebookAutoPostCron(request);
}
