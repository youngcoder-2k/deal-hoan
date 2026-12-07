import type { Metadata } from "next";
import { queryLiveVouchers } from "@/lib/deals/live-vouchers-store";
import type { LiveVoucherCategory } from "@/lib/deals/telegram-vouchers";
import { HelpFooter } from "@/app/components/help/site-chrome";
import MaGiamGiaClient from "./ma-giam-gia-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bản Tin Mã Back & Mã Giảm Giá Shopee Real-Time · DealHoàn",
  description:
    "Cập nhật mã back Shopee, mã ShopeeVIP, mã Instagram/Facebook 50%, mã Bách Hóa, Hàng Việt theo từng khung giờ. Mở link qua DealHoàn tự động gắn hoàn tiền.",
  alternates: {
    canonical: "/ma-giam-gia",
  },
  openGraph: {
    title: "Bản Tin Mã Back & Mã Giảm Giá Shopee · DealHoàn",
    description:
      "Tổng hợp mã back và mã giảm giá Shopee cập nhật liên tục từng khung giờ, bấm mở link tự động nhận hoàn tiền.",
    url: "/ma-giam-gia",
    type: "website",
  },
};

const VALID_CATEGORIES = new Set(["all", "back", "voucher", "deal"]);

export default async function MaGiamGiaPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const rawCat = typeof sp.category === "string" ? sp.category.trim().toLowerCase() : "all";
  const initialCategory = (VALID_CATEGORIES.has(rawCat) ? rawCat : "all") as
    | "all"
    | LiveVoucherCategory;
  const initialQuery = typeof sp.q === "string" ? sp.q.trim() : "";

  const initialData = await queryLiveVouchers({
    category: initialCategory,
    q: initialQuery,
    limit: 50,
  });

  return (
    <>
      <MaGiamGiaClient
        initialData={initialData}
        initialCategory={initialCategory}
        initialQuery={initialQuery}
      />
      <HelpFooter />
    </>
  );
}
