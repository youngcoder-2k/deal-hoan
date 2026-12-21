import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import { queryLiveVouchers } from "@/lib/deals/live-vouchers-store";
import { getDealHubTime } from "@/app/components/deal-hub-time";
import { HelpFooter } from "@/app/components/help/site-chrome";
import { buildPageMetadata, SITE_URL } from "@/lib/seo/site";
import MaGiamGiaClient from "./ma-giam-gia-client";

// Revalidate ISR page every 60 seconds so normal visitors get instant Edge-cached HTML.
export const revalidate = 60;

export function generateMetadata() {
  return themedMetadata(baseMetadata);
}

const baseMetadata: Metadata = buildPageMetadata({
  title: "Mã Giảm Giá Shopee & Báo Mã Back Hôm Nay",
  description:
    "Cập nhật mã back Shopee, mã ShopeeVIP, mã Instagram/Facebook 50%, mã Bách Hóa, Hàng Việt theo từng khung giờ. Mở link qua DealHoàn tự động gắn hoàn tiền.",
  path: "/ma-giam-gia",
  keywords: [
    "mã giảm giá Shopee hôm nay",
    "mã back Shopee",
    "voucher Shopee 50%",
    "mã ShopeeVIP",
    "săn mã Shopee hoàn tiền",
  ],
});

const maGiamGiaJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      name: "Mã Giảm Giá Shopee & Báo Mã Back Hôm Nay",
      url: `${SITE_URL}/ma-giam-gia`,
      description:
        "Tổng hợp mã back và mã giảm giá Shopee cập nhật liên tục từng khung giờ, bấm mở link tự động nhận hoàn tiền.",
      inLanguage: "vi-VN",
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: `${SITE_URL}/` },
        { "@type": "ListItem", position: 2, name: "Mã giảm giá", item: `${SITE_URL}/ma-giam-gia` },
      ],
    },
  ],
};

export default async function MaGiamGiaPage() {
  const initialData = await queryLiveVouchers({
    category: "all",
    q: "",
    limit: 60,
    skipBackgroundSync: true,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(maGiamGiaJsonLd) }}
      />
      <MaGiamGiaClient
        initialData={initialData}
        initialNowMs={getDealHubTime()}
        initialCategory="all"
        initialQuery=""
        initialSlot="auto"
      />
      <HelpFooter />
    </>
  );
}
