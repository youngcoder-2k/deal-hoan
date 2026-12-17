import { themedMetadata } from "@/lib/seo/themed-metadata";
import type { Metadata } from "next";
import { queryLiveVouchers } from "@/lib/deals/live-vouchers-store";
import type { LiveVoucherCategory } from "@/lib/deals/telegram-vouchers";
import { getDealHubTime } from "@/app/components/deal-hub-time";
import { HelpFooter } from "@/app/components/help/site-chrome";
import { buildPageMetadata, SITE_URL } from "@/lib/seo/site";
import MaGiamGiaClient from "./ma-giam-gia-client";

export const dynamic = "force-dynamic";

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

const VALID_CATEGORIES = new Set(["all", "back", "voucher", "deal"]);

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

export default async function MaGiamGiaPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string; slot?: string }>;
}) {
  const sp = await searchParams;
  const rawCat = typeof sp.category === "string" ? sp.category.trim().toLowerCase() : "all";
  const initialCategory = (VALID_CATEGORIES.has(rawCat) ? rawCat : "all") as
    | "all"
    | LiveVoucherCategory;
  const initialQuery = typeof sp.q === "string" ? sp.q.trim() : "";
  const rawSlot = typeof sp.slot === "string" ? sp.slot.trim().toLowerCase() : "";
  const initialSlot = rawSlot === "all" || /^\d{2}:\d{2}$/.test(rawSlot) ? rawSlot : "auto";

  const initialData = await queryLiveVouchers({
    category: initialCategory,
    q: initialQuery,
    limit: 60,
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
        initialCategory={initialCategory}
        initialQuery={initialQuery}
        initialSlot={initialSlot}
      />
      <HelpFooter />
    </>
  );
}
