import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { syncTelegramVouchersOnce } from "@/lib/deals/live-vouchers-store";
import type { LiveVoucherPost } from "@/lib/deals/telegram-vouchers";
import { maybeSendLiveVoucherZaloAlert } from "@/lib/social/zalo-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function handleSyncVouchers(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json(
      { error: "Unauthorized cron execution" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const startedAt = Date.now();
  const rawBurst = Number(request.nextUrl.searchParams.get("burst") || "0");
  const burstSeconds = Number.isFinite(rawBurst)
    ? Math.max(0, Math.min(55, Math.floor(rawBurst)))
    : 0;

  if (burstSeconds <= 0) {
    const pass = await syncTelegramVouchersOnce();
    const zaloAlert =
      pass.upserted > 0 && pass.posts.length > 0
        ? await maybeSendLiveVoucherZaloAlert(pass.posts).catch(() => ({
            sent: false,
            reason: "zalo_alert_error",
          }))
        : { sent: false, reason: "no_new_upserts" };

    return NextResponse.json(
      {
        mode: "single",
        channels: pass.channels,
        fetched: pass.fetched,
        upserted: pass.upserted,
        rateLimited: pass.rateLimited,
        dbAvailable: pass.dbAvailable,
        errors: pass.errors,
        zaloAlert,
        durationMs: Date.now() - startedAt,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Burst mode: poll every 1 second for up to `burstSeconds` (e.g. 55s during first 5 min of peak slots).
  // After iteration 1, passes `afterIds` so unchanged polls do zero shortlink resolution and zero DB writes.
  const deadline = startedAt + burstSeconds * 1000;
  let afterIds: Record<string, number> = {};
  let iterations = 0;
  let totalFetched = 0;
  let totalUpserted = 0;
  let rateLimitedCount = 0;
  let dbAvailable = true;
  let channels: string[] = [];
  let backoffMs = 1000;
  const errors: string[] = [];
  const newlyUpsertedPosts: LiveVoucherPost[] = [];

  while (Date.now() < deadline) {
    const iterStart = Date.now();
    iterations += 1;

    const pass = await syncTelegramVouchersOnce({
      afterIds: iterations === 1 ? undefined : afterIds,
    });

    channels = pass.channels;
    afterIds = pass.maxIds;
    totalFetched += pass.fetched;
    totalUpserted += pass.upserted;
    dbAvailable = pass.dbAvailable;
    if (pass.upserted > 0 && pass.posts.length > 0) {
      newlyUpsertedPosts.push(...pass.posts);
    }

    if (pass.rateLimited) {
      rateLimitedCount += 1;
      backoffMs = Math.min(5000, backoffMs < 3000 ? 3000 : 5000);
    } else {
      backoffMs = 1000;
    }

    if (pass.errors.length > 0 && errors.length < 5) {
      errors.push(...pass.errors.slice(0, 5 - errors.length));
    }

    const elapsedIter = Date.now() - iterStart;
    const waitMs = Math.max(0, backoffMs - elapsedIter);
    if (Date.now() + waitMs >= deadline) break;
    if (waitMs > 0) await sleep(waitMs);
  }

  const zaloAlert =
    newlyUpsertedPosts.length > 0
      ? await maybeSendLiveVoucherZaloAlert(newlyUpsertedPosts).catch(() => ({
          sent: false,
          reason: "zalo_alert_error",
        }))
      : { sent: false, reason: "no_new_upserts" };

  return NextResponse.json(
    {
      mode: "burst",
      burstSeconds,
      channels,
      iterations,
      fetched: totalFetched,
      upserted: totalUpserted,
      rateLimitedCount,
      dbAvailable,
      errors,
      zaloAlert,
      durationMs: Date.now() - startedAt,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  return handleSyncVouchers(request);
}

export async function POST(request: NextRequest) {
  return handleSyncVouchers(request);
}
