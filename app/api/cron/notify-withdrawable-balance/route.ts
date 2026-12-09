import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isAdminUser } from "@/lib/auth/admin";
import {
  MIN_WITHDRAWABLE_BALANCE,
  runWeeklyBalanceReminderJob,
} from "@/lib/email/weekly-balance-reminder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function isAuthorizedRequest(request: NextRequest): Promise<boolean> {
  if (isAuthorizedCron(request)) return true;

  // Also allow an authenticated DealHoàn Admin in the browser to trigger dryRun / testEmail safely
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return false;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return Boolean(user && isAdminUser(user));
  } catch {
    return false;
  }
}

async function handleNotifyWithdrawableBalance(request: NextRequest) {
  if (!(await isAuthorizedRequest(request))) {
    return NextResponse.json(
      { error: "Unauthorized cron execution" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sp = request.nextUrl.searchParams;
  const dryRun = sp.get("dryRun") === "1" || sp.get("dryRun") === "true";
  const force = sp.get("force") === "1" || sp.get("force") === "true";
  const testEmail = sp.get("testEmail")?.trim() || undefined;
  const rawMin = Number(sp.get("minBalance") || String(MIN_WITHDRAWABLE_BALANCE));
  const rawLimit = Number(sp.get("limit") || "200");

  const result = await runWeeklyBalanceReminderJob({
    minBalance: Number.isFinite(rawMin) ? rawMin : MIN_WITHDRAWABLE_BALANCE,
    dryRun,
    force,
    testEmail,
    limit: Number.isFinite(rawLimit) ? rawLimit : 200,
  });

  return NextResponse.json(result, {
    status: result.success ? 200 : 500,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: NextRequest) {
  return handleNotifyWithdrawableBalance(request);
}

export async function POST(request: NextRequest) {
  return handleNotifyWithdrawableBalance(request);
}
