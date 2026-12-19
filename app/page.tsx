import HomeClient from "./home-client";
import { getDeals, getActiveFlashSaleSession, getVouchers } from "@/lib/deals";
import { getPublicCompletedWithdrawals } from "@/lib/deals/public-withdrawals";
import { SEED_FLASH } from "@/lib/deals/seed";
import { pickFlash } from "@/lib/deals/select-flash";

// Revalidate ISR page in background every 15 minutes so normal visitors get instant cached HTML.
export const revalidate = 900;

const homeFaqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Tiền hoàn của DealHoàn đến từ đâu?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "DealHoàn lấy từ phần tiền hoa hồng tiếp thị liên kết (Affiliate) của Shopee, ShopeeFood, Lazada và TikTok Shop. Chúng tôi chia lại phần lớn cho bạn và chỉ giữ một phần nhỏ để duy trì website.",
      },
    },
    {
      "@type": "Question",
      name: "Tôi có cần đăng nhập trước khi mua?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Bạn có thể dán link kiểm tra tiền hoàn trước. Hãy đăng nhập trước khi bấm mua để gắn đơn hàng với tài khoản và theo dõi số dư hoàn tiền.",
      },
    },
    {
      "@type": "Question",
      name: "Khoản hoàn dự kiến có phải số tiền cuối cùng?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Chưa. Mức hoàn dự kiến giúp bạn tham khảo trước khi mua. Khoản thực nhận phụ thuộc giá trị thanh toán hợp lệ, điều kiện chương trình và kết quả đối soát của sàn.",
      },
    },
    {
      "@type": "Question",
      name: "Khi nào tôi có thể rút tiền hoàn?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Sau khi đơn hàng được đối soát và duyệt khoản hoàn, bạn có thể rút miễn phí về tài khoản ngân hàng 24/7 khi số dư khả dụng đạt tối thiểu 10.000đ.",
      },
    },
    {
      "@type": "Question",
      name: "Đơn hủy hoặc trả hàng có được hoàn tiền không?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Đơn hủy, hoàn trả hoặc không đáp ứng điều kiện chương trình sẽ không được duyệt hoàn tiền. Chỉ giao dịch thành công hợp lệ mới được cộng vào ví khả dụng.",
      },
    },
    {
      "@type": "Question",
      name: "Mua qua link nào để được ghi nhận hoàn tiền?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Hãy dùng nút Mua ngay hoặc link nhận hoàn mới tạo từ DealHoàn và hoàn tất đặt hàng trực tiếp trên ứng dụng sàn mà không bấm qua link tiếp thị khác.",
      },
    },
  ],
};

export default async function Home() {
  const [deals, flashSession, vouchers, recentWithdrawals] = await Promise.all([
    getDeals(),
    getActiveFlashSaleSession().catch(() => null),
    getVouchers().catch(() => []),
    getPublicCompletedWithdrawals(50).catch(() => []),
  ]);

  const rawFlash = Array.isArray(deals?.flash) && deals.flash.length > 0 ? deals.flash : pickFlash(SEED_FLASH);
  const validFlash = rawFlash.filter((d) => d.price > 0 && d.price <= 1_500_000);
  const finalFlash = validFlash.length > 0 ? validFlash : pickFlash(SEED_FLASH);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homeFaqJsonLd) }}
      />
      <HomeClient
        flashDeals={finalFlash}
        hotDeals={deals?.hot || []}
        vouchers={vouchers}
        source={deals?.source || "live"}
        flashEndTime={flashSession?.endTime ? flashSession.endTime * 1000 : undefined}
        flashSlot={flashSession?.timeSlot}
        recentWithdrawals={recentWithdrawals}
      />
    </>
  );
}
