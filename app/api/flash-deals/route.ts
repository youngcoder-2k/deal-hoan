import { NextResponse, type NextRequest } from "next/server";
import {
  queryFlashDeals,
  type FlashDealSort,
  type FlashDealTier,
} from "@/lib/deals/flash-deals";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;

  const date = sp.get("date") || "today";
  const slot = sp.get("slot") || "all";
  const tier = (sp.get("tier") || "all") as FlashDealTier;
  const sort = (sp.get("sort") || "hot") as FlashDealSort;
  const q = sp.get("q") || "";
  const minAmount = Number(sp.get("minAmount") || "0");
  const page = Number(sp.get("page") || "1");
  const limit = Number(sp.get("limit") || "24");
  const seed = Number(sp.get("seed") || "0");

  try {
    const result = await queryFlashDeals({
      date,
      slot,
      tier,
      sort,
      q,
      minAmount: Number.isFinite(minAmount) ? minAmount : 0,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 24,
      seed: Number.isFinite(seed) && seed > 0 ? seed : undefined,
    });

    const updatedMs = Date.parse(result.updatedAt);
    const isFreshForCdn =
      !result.stale &&
      Number.isFinite(updatedMs) &&
      Date.now() - updatedMs < 15 * 60 * 1000;

    return NextResponse.json(result, {
      status: 200,
      headers: {
        "Cache-Control": isFreshForCdn
          ? "public, s-maxage=120, stale-while-revalidate=300"
          : "no-store",
      },
    });
  } catch (err) {
    console.error("[api/flash-deals] unexpected error:", err);
    return NextResponse.json(
      { error: "Không thể tải danh sách deal lúc này. Vui lòng thử lại sau." },
      { status: 500 }
    );
  }
}
