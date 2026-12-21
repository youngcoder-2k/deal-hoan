import { isAuthorizedCron } from "@/lib/cron/auth";
import { NextRequest, NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  return handleSyncDeals(request);
}

export async function POST(request: NextRequest) {
  return handleSyncDeals(request);
}

/**
 * Lightweight cache revalidation endpoint.
 * Headless Chromium scraping was removed from Vercel Functions to save ~91 MB of
 * Functions Storage per deployment and Active CPU; Flash Sale deals sync via GitHub Actions.
 */
async function handleSyncDeals(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { error: "Unauthorized cron execution" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  revalidatePath("/");
  revalidatePath("/san-deal");
  revalidateTag("deals", { expire: 0 });

  return NextResponse.json(
    {
      status: "revalidated",
      mode: "lightweight",
      note: "Flash Sale sync runs on GitHub Actions; Chromium removed from Vercel.",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
