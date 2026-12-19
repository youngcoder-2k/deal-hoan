import { NextResponse, type NextRequest } from "next/server";
import { queryLiveVouchers } from "@/lib/deals/live-vouchers-store";
import type { LiveVoucherCategory } from "@/lib/deals/telegram-vouchers";

export const dynamic = "force-dynamic";

const VALID_CATEGORIES = new Set(["all", "back", "voucher", "deal"]);

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const rawCat = (sp.get("category") || "all").trim().toLowerCase();
  const category = (VALID_CATEGORIES.has(rawCat) ? rawCat : "all") as
    | "all"
    | LiveVoucherCategory;
  const q = sp.get("q") || "";
  const limit = Number(sp.get("limit") || "40");
  const forceRefresh = sp.get("refresh") === "1";

  try {
    const result = await queryLiveVouchers({
      category,
      q,
      limit: Number.isFinite(limit) ? limit : 40,
      forceRefresh,
    });

    const cacheHeader = forceRefresh
      ? "no-store"
      : result.isPeakWindow
        ? "public, s-maxage=15, stale-while-revalidate=45"
        : "public, s-maxage=120, stale-while-revalidate=300";

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": cacheHeader },
    });
  } catch (err) {
    console.error("[api/live-vouchers] error:", err);
    return NextResponse.json(
      { error: "Không thể tải bản tin mã giảm giá lúc này." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
