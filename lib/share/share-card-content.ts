import { buildReferralLink, formatReferralCode } from "@/lib/referral/links";

export interface WithdrawalSharePayload {
  amount: number;
  bankName?: string;
  status: "completed" | "pending";
  dateLabel?: string;
  isTotalSummary?: boolean;
}

export interface ShareCardUserContext {
  userId?: string | null;
  origin?: string;
  isReferredUser?: boolean | null;
  welcomeReward?: number;
  referrerSharePercent?: number;
}

export function formatShareVnd(amount: number): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return `${safe.toLocaleString("vi-VN")}đ`;
}

/**
 * Strips any digits/account numbers so public share cards NEVER leak sensitive banking numbers.
 */
export function sanitizeBankNameForShare(bankName?: string | null): string {
  const cleaned = String(bankName || "")
    .replace(/[•*xX\-_.]{2,}\s*\d+/g, "")
    .replace(/\b\d{4,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Tài khoản ngân hàng";
}

export function buildShareTargetUrl(ctx: ShareCardUserContext): {
  url: string;
  displayUrl: string;
  refCode: string | null;
} {
  const fallbackOrigin =
    (typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_SITE_URL : undefined) ||
    "https://dealhoan.com";
  const cleanOrigin = (ctx.origin || fallbackOrigin)
    .trim()
    .replace(/\/+$/, "")
    .replace(/^(https?:\/\/)www\.(dealhoan\.com)$/i, "$1$2");

  if (ctx.userId && ctx.userId.trim()) {
    const url = buildReferralLink(ctx.userId, cleanOrigin);
    const refCode = formatReferralCode(ctx.userId);
    const displayUrl = url.replace(/^https?:\/\//i, "");
    return { url, displayUrl, refCode };
  }

  return {
    url: cleanOrigin,
    displayUrl: cleanOrigin.replace(/^https?:\/\//i, ""),
    refCode: null,
  };
}

export function buildWithdrawalShareCaption(
  payload: WithdrawalSharePayload,
  ctx: ShareCardUserContext
): string {
  const { url, refCode } = buildShareTargetUrl(ctx);
  const welcomeReward = Math.max(0, Math.round(ctx.welcomeReward ?? 20000));
  const welcomeLabel = formatShareVnd(welcomeReward);
  const refTail =
    refCode && welcomeReward > 0
      ? `, đăng ký qua link này nhận thêm +${welcomeLabel} quà chào mừng`
      : "";

  const amount = formatShareVnd(payload.amount);
  if (payload.isTotalSummary) {
    return `Tổng tiền hoàn mua sắm từ DealHoàn mình đã rút về ngân hàng là ${amount} rồi nè. Mua Shopee / ShopeeFood / TikTok như bình thường thôi mà gom lại được kha khá${refTail}: ${url}`;
  }
  if (payload.status === "completed") {
    return `Tiền hoàn mua sắm trên DealHoàn vừa về ngân hàng ${amount} thật nha mọi người. Mua Shopee / đặt ShopeeFood nhớ dán link trước khi thanh toán${refTail}: ${url}`;
  }
  return `Vừa tạo lệnh rút ${amount} tiền hoàn mua sắm từ DealHoàn về ngân hàng nè. Ai hay mua Shopee / TikTok nhớ dùng thử nhé${refTail}: ${url}`;
}

export function buildWithdrawalShareFilename(): string {
  return "dealhoan-rut-tien.png";
}

/**
 * Sharer-facing guidance shown inside the modal (NEVER printed onto the shared image).
 * Strictly hides referrer commission percentage from invited users (isReferredUser === true).
 */
export function getSharerIncentiveNote(ctx: ShareCardUserContext): string {
  if (!ctx.userId) {
    return "Đăng nhập DealHoàn để gắn sẵn mã QR link mời cá nhân lên ảnh.";
  }
  if (ctx.isReferredUser === true) {
    return "Lưu ảnh hoặc chia sẻ ngay lên Threads, Story, Zalo cho bạn bè cùng mua sắm nhận hoàn tiền.";
  }
  const pct = ctx.referrerSharePercent ?? 5;
  return `Mã QR trên ảnh đã gắn sẵn link mời của bạn — khi bạn bè quét QR mua sắm qua DealHoàn, bạn tự động nhận ${pct}% hoa hồng trọn đời.`;
}
