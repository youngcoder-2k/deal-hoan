import { themedMetadata } from "@/lib/seo/themed-metadata";
import { Suspense } from "react";
import type { Metadata } from "next";
import { buildPageMetadata, SITE_URL } from "@/lib/seo/site";
import AssistantChatClient from "./assistant-chat-client";

export function generateMetadata() {
  return themedMetadata(baseMetadata);
}

const baseMetadata: Metadata = buildPageMetadata({
  title: "Trợ lý AI DealHoàn — Giải đáp hoàn tiền 24/7",
  description:
    "Hỏi đáp nhanh cùng Trợ lý AI DealHoàn về cách mua nhận hoàn tiền Shopee, ShopeeFood, Lazada, TikTok Shop, theo dõi đơn hàng, rút tiền miễn phí từ 10.000đ và giới thiệu bạn bè.",
  path: "/tro-ly-ai",
});

const breadcrumbJsonLd = {
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [
    { "@type": "ListItem", position: 1, name: "Trang chủ", item: `${SITE_URL}/` },
    { "@type": "ListItem", position: 2, name: "Trợ lý AI", item: `${SITE_URL}/tro-ly-ai` },
  ],
};

export default function TroLyAiPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <Suspense fallback={null}>
        <AssistantChatClient />
      </Suspense>
    </>
  );
}
