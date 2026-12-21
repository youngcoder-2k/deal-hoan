import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import { queryFlashDeals } from "@/lib/deals/flash-deals";
import { getDealHubTime } from "@/app/components/deal-hub-time";
import { HelpFooter } from "@/app/components/help/site-chrome";
import { buildPageMetadata, SITE_URL } from "@/lib/seo/site";
import SanDealClient from "./san-deal-client";

// Revalidate ISR page in background every 3 minutes so normal visitors get instant CDN-cached HTML.
export const revalidate = 180;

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

export default async function SanDealPage() {
  const initialData = await queryFlashDeals({
    date: "today",
    slot: "auto",
    tier: "all",
    q: "",
    sort: "hot",
    page: 1,
    limit: 24,
  });

  const resolvedInitialSlot = initialData.resolvedSlot || "all";

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(sanDealJsonLd) }}
      />
      <SanDealClient
        initialData={initialData}
        initialNowMs={getDealHubTime()}
        initialQuery=""
        initialTier="all"
        initialSlot={resolvedInitialSlot}
        initialSlotAuto
      />
      <HelpFooter />
    </>
  );
}
