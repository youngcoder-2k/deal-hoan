import { buildReferralLink, formatReferralCode } from "@/lib/referral/links";

export type ShareCardFormat = "post" | "story";

export type ShareCardPayload =
  | {
      kind: "cashback";
      platform: string;
      productName: string;
      orderValue?: number;
      cashbackAmount: number;
      cashbackRate?: number;
      isEstimate?: boolean;
      dateLabel?: string;
    }
  | {
      kind: "withdrawal";
      amount: number;
      bankName?: string;
      status: "completed" | "pending";
      dateLabel?: string;
      isTotalSummary?: boolean;
    }
  | {
      kind: "invite";
      totalSaved?: number;
      welcomeReward?: number;
    };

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

export function normalizeSharePlatform(platform?: string | null): string {
  const raw = String(platform || "").trim();
  if (!raw) return "Shopee";
  const lower = raw.toLowerCase();
  if (lower.includes("food")) return "ShopeeFood";
  if (lower.includes("tiktok")) return "TikTok Shop";
  if (lower.includes("lazada")) return "Lazada";
  if (lower.includes("shopee")) return "Shopee";
  return raw;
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

export function buildShareCaption(
  payload: ShareCardPayload,
  ctx: ShareCardUserContext
): string {
  const { url, refCode } = buildShareTargetUrl(ctx);
  const welcomeReward = Math.max(0, Math.round(ctx.welcomeReward ?? 20000));
  const welcomeLabel = formatShareVnd(welcomeReward);
  const refTail =
    refCode && welcomeReward > 0
      ? `, đăng ký qua link này nhận thêm +${welcomeLabel} quà chào mừng`
      : "";

  if (payload.kind === "cashback") {
    const platform = normalizeSharePlatform(payload.platform);
    const amount = Math.max(0, Math.round(payload.cashbackAmount || 0));
    const rate = Number(payload.cashbackRate || 0);
    if (amount > 0) {
      const verb = payload.isEstimate ? "check thử đơn" : "nhận hoàn đơn";
      return `Vừa ${verb} ${platform} trên DealHoàn được hoàn ${formatShareVnd(amount)} tiền mặt rút thẳng về ngân hàng luôn. Ai hay mua Shopee / đặt ShopeeFood nhớ dán link lấy hoàn nhé${refTail}: ${url}`;
    }
    if (rate > 0) {
      return `Mẹo đặt ${platform} được hoàn đến ${rate.toLocaleString("vi-VN")}% tiền mặt rút về ngân hàng nè. Trước khi đặt chỉ cần dán link qua DealHoàn${refTail}: ${url}`;
    }
    return `Mẹo mua ${platform} được hoàn tiền mặt rút thẳng về ngân hàng trên DealHoàn nè${refTail}: ${url}`;
  }

  if (payload.kind === "withdrawal") {
    const amount = formatShareVnd(payload.amount);
    if (payload.isTotalSummary) {
      return `Tổng tiền hoàn mua sắm từ DealHoàn mình đã rút về ngân hàng là ${amount} rồi nè. Mua Shopee / ShopeeFood / TikTok như bình thường thôi mà gom lại được kha khá${refTail}: ${url}`;
    }
    if (payload.status === "completed") {
      return `Tiền hoàn mua sắm trên DealHoàn vừa về ngân hàng ${amount} thật nha mọi người. Mua Shopee / đặt ShopeeFood nhớ dán link trước khi thanh toán${refTail}: ${url}`;
    }
    return `Vừa tạo lệnh rút ${amount} tiền hoàn mua sắm từ DealHoàn về ngân hàng nè. Ai hay mua Shopee / TikTok nhớ dùng thử nhé${refTail}: ${url}`;
  }

  const saved = Math.max(0, Math.round(payload.totalSaved || 0));
  const inviteWelcome = formatShareVnd(payload.welcomeReward ?? welcomeReward);
  if (saved > 0) {
    return `Mình đã nhận hoàn ${formatShareVnd(saved)} tiền mặt khi mua Shopee · ShopeeFood · TikTok trên DealHoàn. Đăng ký qua link này nhận ngay +${inviteWelcome} quà chào mừng: ${url}`;
  }
  return `Mẹo mua Shopee · ShopeeFood · TikTok Shop · Lazada được hoàn thêm tiền mặt rút thẳng ngân hàng nè. Đăng ký DealHoàn qua link này nhận ngay +${inviteWelcome} quà chào mừng: ${url}`;
}

export function buildShareFilename(
  payload: ShareCardPayload,
  format: ShareCardFormat
): string {
  const prefix =
    payload.kind === "withdrawal"
      ? "dealhoan-rut-tien"
      : payload.kind === "invite"
        ? "dealhoan-moi-ban"
        : "dealhoan-hoan-tien";
  return `${prefix}-${format}.png`;
}

/**
 * Sharer-facing guidance shown inside the modal (NEVER printed onto the shared image).
 * Strictly hides referrer commission percentage from invited users (isReferredUser === true).
 */
export function getSharerIncentiveNote(ctx: ShareCardUserContext): string {
  if (!ctx.userId) {
    return "Đăng nhập DealHoàn trước khi tạo ảnh để gắn sẵn mã QR link mời cá nhân lên ảnh.";
  }
  if (ctx.isReferredUser === true) {
    return "Lưu ảnh hoặc chia sẻ ngay lên Threads, Story, Zalo cho bạn bè cùng mua sắm nhận hoàn tiền.";
  }
  const pct = ctx.referrerSharePercent ?? 5;
  return `Mã QR trên ảnh đã gắn sẵn link mời của bạn — khi bạn bè quét QR mua sắm qua DealHoàn, bạn tự động nhận ${pct}% hoa hồng trọn đời.`;
}
