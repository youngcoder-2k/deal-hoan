import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { runScheduledZaloDigest } from "@/lib/social/zalo-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function handleZaloBotCron(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { error: "Unauthorized cron execution" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const force = request.nextUrl.searchParams.get("force") === "1";
  const result = await runScheduledZaloDigest({
    force,
    actorType: "cron",
    actorId: "zalo_bot_cron",
  });

  return NextResponse.json(result, {
    status: result.skipped || result.success ? 200 : 500,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  return handleZaloBotCron(request);
}

export async function POST(request: NextRequest) {
  return handleZaloBotCron(request);
}
