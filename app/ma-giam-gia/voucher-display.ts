import type { LiveVoucherPost } from "@/lib/deals/telegram-vouchers";

type VoucherDisplay = {
  title: string;
  subtitle: string;
  icon: "bag" | "home" | "basket" | "food" | "shirt" | "tag";
};

function iconFor(title: string): VoucherDisplay["icon"] {
  if (/shopee\s*food|đồ ăn|ẩm thực/i.test(title)) return "food";
  if (/(?:bách|tạp) h(?:óa|oá)/i.test(title)) return "basket";
  if (/gia dụng|nhà cửa|nội thất|đồ bếp/i.test(title)) return "home";
  if (/thời trang|quần áo|giày dép/i.test(title)) return "shirt";
  return /shopee|toàn sàn/i.test(title) ? "bag" : "tag";
}

function cleanLine(line: string, codes: string[]) {
  let text = line.normalize("NFC").replace(/[🔥⚡📣⭐️👉►⚠⏰]+/gu, " ").replace(/\s+/g, " ").trim();
  if (text === text.toUpperCase() && /\s/.test(text)) {
    text = text.replace(/\S+/g, (word) =>
      codes.some((code) => word.includes(code)) ? word : word.toLowerCase()
    );
  }
  text = text
    .replace(/\bshopee\s*vip\b/gi, "Shopee VIP")
    .replace(/\bshopee\s*food\b/gi, "ShopeeFood")
    .replace(/\bshopee\b/gi, "Shopee")
    .replace(/(\d)k\b/g, "$1K")
    .replace(/(\d)Đ/g, "$1đ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Only split the feed's explicit cap/minimum syntax. General announcements and
// product prices must not be reinterpreted as voucher terms.
const cappedDiscount =
  /^giảm\s+(\d+%)\s*,?\s*(?:max|tối đa)\s*(\d+(?:[.,]\d+)*(?:tr|k|đ))(?:\s*\/\s*(\d+(?:[.,]\d+)*(?:tr|k|đ)))?(?:\s+(.+))?$/i;

function amount(value: string) {
  return value.toUpperCase().replace(/TR$/, " triệu").replace(/Đ$/, "đ");
}

export function getVoucherDisplay(post: LiveVoucherPost): VoucherDisplay {
  const headline = cleanLine(post.title, post.codes)
    .replace(/^(?:\d{1,2}:\d{2}(?::\d{2})?:? )?back mã [a-z0-9]{4,24}\b\s*[:–-]?\s*/i, "")
    .replace(/\.?\s*đã dùng \d{1,3}\s*%\.?$/i, "")
    .trim();
  let title = headline.charAt(0).toUpperCase() + headline.slice(1) || "Ưu đãi Shopee";
  let subtitle = cleanLine(post.body.split("\n", 1)[0], post.codes);
  const match = title.match(cappedDiscount);
  if (match) {
    const [, percent, cap, minimum, scope = ""] = match;
    const label = scope
      .replace(/^Shopee VIP$/i, "cho Shopee VIP")
      .replace(/^bách h(?:óa|oá)$/i, "ngành Bách hóa")
      .replace(/^hàng việt$/i, "Hàng Việt");
    title = `Giảm ${percent} ${label}`.trim();
    subtitle = `Tối đa ${amount(cap)}` + (minimum ? ` · Đơn từ ${amount(minimum)}` : "");
  } else {
    const flat = title.match(/^giảm (\d+(?:tr|k|đ))\s*\/\s*(\d+(?:tr|k|đ))(?: (.+))?$/i);
    if (flat) {
      title = `Giảm ${amount(flat[1])} ${flat[3] || ""}`.trim();
      subtitle = `Đơn từ ${amount(flat[2])}`;
    }
  }
  return { title, subtitle, icon: iconFor(title) };
}
