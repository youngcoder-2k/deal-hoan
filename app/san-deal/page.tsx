import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import {
  queryFlashDeals,
  type FlashDealTier,
} from "@/lib/deals/flash-deals";
import { getDealHubTime } from "@/app/components/deal-hub-time";
import { HelpFooter } from "@/app/components/help/site-chrome";
import { buildPageMetadata, SITE_URL } from "@/lib/seo/site";
import SanDealClient from "./san-deal-client";

export const dynamic = "force-dynamic";

export function generateMetadata() {
  return themedMetadata(baseMetadata);
}

const baseMetadata: Metadata = buildPageMetadata({
  title: "Săn Deal Flash Sale 1K, 9K, 29K Shopee Theo Khung Giờ",
  description:
    "Tổng hợp hàng nghìn deal Flash Sale Shopee 1K, 9K, 29K, 99K cập nhật liên tục theo khung giờ 00h, 09h, 12h, 15h, 17h, 19h, 21h. Mua qua DealHoàn tự động gắn hoàn tiền.",
  path: "/san-deal",
  keywords: [
    "săn deal 1K Shopee",
    "deal 9K Shopee",
    "deal 29K Shopee",
    "Flash Sale Shopee hôm nay",
    "săn sale Shopee hoàn tiền",
  ],
});

const VALID_TIERS: FlashDealTier[] = ["all", "1k", "9k", "29k", "99k", "deep"];

const sanDealJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      name: "Săn Deal Flash Sale 1K, 9K, 29K Shopee",
      url: `${SITE_URL}/san-deal`,
      description:
        "Danh sách deal Flash Sale Shopee 1K, 9K, 29K theo khung giờ cập nhật liên tục, tự động gắn hoàn tiền DealHoàn.",
      inLanguage: "vi-VN",
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "Săn Deal 1K", item: `${SITE_URL}/san-deal` },
      ],
    },
  ],
};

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
  const rawSlot = typeof sp.slot === "string" ? sp.slot.trim().toLowerCase() : "";
  const hasExplicitSlot = rawSlot === "all" || /^\d{2}:\d{2}$/.test(rawSlot);
  const requestedSlot = hasExplicitSlot ? rawSlot : "auto";

  const initialData = await queryFlashDeals({
    date: "today",
    slot: requestedSlot,
    tier: initialTier,
    q: initialQuery,
    sort: "hot",
    page: 1,
    limit: 24,
  });

  const resolvedInitialSlot = initialData.resolvedSlot || (requestedSlot === "auto" ? "all" : requestedSlot);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(sanDealJsonLd) }}
      />
      <SanDealClient
        initialData={initialData}
        initialNowMs={getDealHubTime()}
        initialQuery={initialQuery}
        initialTier={initialTier}
        initialSlot={resolvedInitialSlot}
        initialSlotAuto={!hasExplicitSlot}
      />
      <HelpFooter />
    </>
  );
}
