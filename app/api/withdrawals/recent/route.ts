import { NextResponse } from "next/server";
import { getPublicCompletedWithdrawals } from "@/lib/deals/public-withdrawals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const items = await getPublicCompletedWithdrawals(50, { freshness: "api" });
  return NextResponse.json(
    { items },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
