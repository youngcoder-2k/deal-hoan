import type { Metadata } from "next";
import {
  queryFlashDeals,
  type FlashDealTier,
} from "@/lib/deals/flash-deals";
import { HelpFooter } from "@/app/components/help/site-chrome";
import SanDealClient from "./san-deal-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Săn Deal Flash Sale 1K, 9K, 29K Shopee · DealHoàn",
  description:
    "Tổng hợp hàng nghìn deal Flash Sale Shopee 1K, 9K, 29K, 99K theo khung giờ 00h, 09h, 12h, 15h, 17h, 19h, 21h. Mua qua DealHoàn tự động gắn hoàn tiền.",
  alternates: {
    canonical: "/san-deal",
  },
  openGraph: {
    title: "Săn Deal Flash Sale 1K, 9K, 29K Shopee · DealHoàn",
    description:
      "Danh sách deal Flash Sale Shopee theo khung giờ cập nhật liên tục, bấm Săn ngay tự động gắn hoàn tiền về ví DealHoàn.",
    url: "/san-deal",
    type: "website",
  },
};

const VALID_TIERS: FlashDealTier[] = ["all", "1k", "9k", "29k", "99k", "deep"];

export default async function SanDealPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tier?: string; slot?: string }>;
}) {
  const sp = await searchParams;
  const initialQuery = typeof sp.q === "string" ? sp.q.trim() : "";
  const rawTier = typeof sp.tier === "string" ? sp.tier.trim().toLowerCase() : "all";
  const initialTier: FlashDealTier = VALID_TIERS.includes(rawTier as FlashDealTier)
    ? (rawTier as FlashDealTier)
    : "all";
  const initialSlot =
    typeof sp.slot === "string" && /^\d{2}:\d{2}$/.test(sp.slot.trim())
      ? sp.slot.trim()
      : "all";

  const initialData = await queryFlashDeals({
    date: "today",
    slot: initialSlot,
    tier: initialTier,
    q: initialQuery,
    sort: "hot",
    page: 1,
    limit: 24,
  });

  return (
    <>
      <SanDealClient
        initialData={initialData}
        initialQuery={initialQuery}
        initialTier={initialTier}
        initialSlot={initialSlot}
      />
      <HelpFooter />
    </>
  );
}
