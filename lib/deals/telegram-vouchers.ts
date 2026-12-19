/**
 * Live Telegram public-channel voucher & back-code scraper + shortlink rewriter.
 * Reads public `https://t.me/s/<channel>` feeds, strips third-party branding &
 * affiliate tracking, resolves wrapper shortlinks (e.g. dealgiare.com / longhousee.online /
 * s.shopee.vn / shp.ee) into clean canonical Shopee URLs, and extracts copyable voucher codes.
 */

import { cleanShopeeUrl, isShopeeUrl, resolveShopeeShortlink } from "@/lib/deals/affiliate";
import { getVietnamNowParts } from "@/lib/deals/flash-deals-shared";

export type LiveVoucherCategory = "back" | "voucher" | "deal";

export type LiveVoucherLink = {
  label: string;
  cleanShopeeUrl: string;
  goUrl?: string;
  isProduct: boolean;
};

export type LiveVoucherPost = {
  id: string; // e.g. "longhousee/136508"
  sourceChannel: string;
  messageId: number;
  category: LiveVoucherCategory;
  title: string;
  body: string;
  codes: string[];
  usedPercent: number | null;
  links: LiveVoucherLink[];
  imageUrl: string | null;
  postedAt: string; // ISO string
  syncedAt: string; // ISO string
};

export const DEFAULT_TELEGRAM_CHANNELS = ["longhousee"] as const;

/** Peak Vietnam sale hours where back-codes drop heavily in the first 5 minutes. */
export const PEAK_VOUCHER_HOURS_VN = [0, 2, 9, 12, 15, 17, 18, 19, 20, 21, 22] as const;

export function getConfiguredTelegramChannels(): string[] {
  const raw = process.env.TELEGRAM_VOUCHER_CHANNELS?.trim();
  if (!raw) return [...DEFAULT_TELEGRAM_CHANNELS];
  const parsed = raw
    .split(",")
    .map((c) => c.trim().replace(/^@/, "").replace(/^https?:\/\/t\.me\/(?:s\/)?/i, "").replace(/\/.*$/, ""))
    .filter((c) => /^[a-zA-Z0-9_]{3,64}$/.test(c));
  return parsed.length > 0 ? parsed : [...DEFAULT_TELEGRAM_CHANNELS];
}

/** True during minutes :00 through :04 (first 5 minutes) of any peak VN sale hour. */
export function isPeakVoucherBurstWindow(nowMs = Date.now()): boolean {
  const vn = getVietnamNowParts(nowMs);
  return (
    (PEAK_VOUCHER_HOURS_VN as readonly number[]).includes(vn.hour) &&
    vn.minute >= 0 &&
    vn.minute < 5
  );
}

/** Decode common HTML entities found in Telegram `t.me/s/` snippets. */
function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#33;/gi, "!")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

const COMPETITOR_LINE_PATTERNS = [
  /longhousee\.com/i,
  /longhousee\.online/i,
  /t\.me\/(canhback|longhousee)/i,
  /facebook\.com\/groups\/longhousee/i,
  /hoàn tiền tại:\s*https?:\/\//i,
  /app\s+longhousee/i,
  /tại\s+app\s+longhousee/i,
  /kênh\s+báo\s+back\s+mã/i,
  /ưu\s+đãi\s+tháng\s+\d+:\s*https?:\/\/longhousee/i,
  /list\s+\d+\s+shop.*longhousee/i,
  /flash\s+deal:\s*https?:\/\/longhousee/i,
];

function isCompetitorDomain(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host === "longhousee.com" ||
      host.endsWith(".longhousee.com") ||
      host === "t.me" ||
      host.endsWith(".t.me") ||
      host.includes("facebook.com")
    );
  } catch {
    return false;
  }
}

function isWrapperShortlink(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host === "dealgiare.com" ||
      host.endsWith(".dealgiare.com") ||
      host === "longhousee.online" ||
      host.endsWith(".longhousee.online") ||
      host === "s.shopee.vn" ||
      host === "vn.shp.ee" ||
      host === "shp.ee" ||
      host === "shope.ee" ||
      host === "spf.shopee.vn"
    );
  } catch {
    return false;
  }
}

// In-memory shortlink cache (shortUrl -> cleanShopeeUrl) to avoid redundant hops
const resolvedUrlCache = new Map<string, { url: string; expiresAt: number }>();
const SHORTLINK_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

function extractOriginShopeeFromHtml(html: string): string | null {
  if (!html) return null;

  // 1. Direct `origin_link=` inside an_redir HTML/JS (how dealgiare.com / longhousee.online wraps Shopee)
  const originMatch = html.match(/origin_link=([^"'&\\\s<>]+)/i);
  if (originMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(originMatch[1]);
      if (decoded.startsWith("http") && isShopeeUrl(decoded)) {
        return cleanShopeeUrl(decoded);
      }
    } catch {
      // fall through
    }
  }

  // 2. Direct s.shopee.vn/an_redir URL inside HTML/script
  const anRedirMatch = html.match(/https?:\/\/s\.shopee\.vn\/an_redir\?[^"'\s<>]+/i);
  if (anRedirMatch?.[0]) {
    const normalized = anRedirMatch[0].replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
    const cleaned = cleanShopeeUrl(normalized);
    if (cleaned.startsWith("http") && isShopeeUrl(cleaned)) {
      return cleaned;
    }
  }

  // 3. Direct shopee.vn URL embedded in HTML/meta refresh
  const directShopee = html.match(/https?:\/\/(?:www\.)?shopee\.vn\/[^"'\s<>\\]+/i);
  if (directShopee?.[0]) {
    const cleaned = cleanShopeeUrl(directShopee[0].replace(/\\u0026/g, "&").replace(/&amp;/g, "&"));
    if (cleaned.startsWith("http") && !cleaned.includes("/error_page") && !cleaned.includes("/buyer/login")) {
      return cleaned;
    }
  }

  return null;
}

/**
 * Unwraps third-party affiliate wrappers (`dealgiare.com`, `longhousee.online`, `s.shopee.vn`, `shp.ee`)
 * into a 100% clean canonical `shopee.vn` URL with all old affiliate tracking stripped.
 */
export async function resolveVoucherShortlink(
  rawUrl: string,
  options?: { fetcher?: typeof fetch }
): Promise<string | null> {
  const trimmed = rawUrl.trim().replace(/[.,;!?)"'\]>]+$/, "");
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) return null;
  if (isCompetitorDomain(trimmed)) return null;

  const now = Date.now();
  const cached = resolvedUrlCache.get(trimmed);
  if (cached && cached.expiresAt > now) {
    return cached.url || null;
  }

  // Already a direct clean Shopee link
  if (isShopeeUrl(trimmed) && !isWrapperShortlink(trimmed)) {
    const cleaned = cleanShopeeUrl(trimmed);
    resolvedUrlCache.set(trimmed, { url: cleaned, expiresAt: now + SHORTLINK_CACHE_TTL_MS });
    return cleaned;
  }

  const fetcher = options?.fetcher ?? fetch;
  let current = trimmed;

  try {
    for (let hop = 0; hop < 4; hop++) {
      // If we hit a Shopee shortlink (s.shopee.vn/xyz, shp.ee/xyz), delegate to existing resolver
      try {
        const host = new URL(current).hostname.toLowerCase();
        if (host === "s.shopee.vn" && current.includes("origin_link=")) {
          const cleaned = cleanShopeeUrl(current);
          resolvedUrlCache.set(trimmed, { url: cleaned, expiresAt: now + SHORTLINK_CACHE_TTL_MS });
          return cleaned;
        }
        if (host === "s.shopee.vn" || host === "vn.shp.ee" || host === "shp.ee" || host === "shope.ee") {
          const expanded = await resolveShopeeShortlink(current, { fetcher });
          if (expanded && isShopeeUrl(expanded) && !isWrapperShortlink(expanded)) {
            const cleaned = cleanShopeeUrl(expanded);
            if (cleaned && isShopeeUrl(cleaned) && !isWrapperShortlink(cleaned)) {
              resolvedUrlCache.set(trimmed, { url: cleaned, expiresAt: now + SHORTLINK_CACHE_TTL_MS });
              return cleaned;
            }
          }
          break;
        }
      } catch {
        break;
      }

      const res = await fetcher(current, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(4500),
      });

      const loc = res.headers.get("location");
      if (loc) {
        const nextUrl = new URL(loc, current).toString();
        if (nextUrl.includes("origin_link=")) {
          const cleaned = cleanShopeeUrl(nextUrl);
          resolvedUrlCache.set(trimmed, { url: cleaned, expiresAt: now + SHORTLINK_CACHE_TTL_MS });
          return cleaned;
        }
        if (isShopeeUrl(nextUrl) && !isWrapperShortlink(nextUrl)) {
          const cleaned = cleanShopeeUrl(nextUrl);
          resolvedUrlCache.set(trimmed, { url: cleaned, expiresAt: now + SHORTLINK_CACHE_TTL_MS });
          return cleaned;
        }
        current = nextUrl;
        continue;
      }

      if (res.ok) {
        const html = await res.text();
        const extracted = extractOriginShopeeFromHtml(html);
        if (extracted) {
          resolvedUrlCache.set(trimmed, { url: extracted, expiresAt: now + SHORTLINK_CACHE_TTL_MS });
          return extracted;
        }
      }
      break;
    }
  } catch {
    // Non-fatal: skip broken link
  }

  return null;
}

const CODE_STOPWORDS = new Set([
  "SHOPEE",
  "SHOPEEVIP",
  "SHOPEEFOOD",
  "TIKTOK",
  "TIKTOKSHOP",
  "LAZADA",
  "FLASH",
  "DEAL",
  "BACK",
  "MALL",
  "LIVE",
  "VIDEO",
  "HTTPS",
  "HTTP",
  "FREESHIP",
  "VOUCHER",
  "INSTAGRAM",
  "FACEBOOK",
  "TOANSAN",
  "BACHHOA",
  "HANGVIET",
]);

/**
 * Extracts ONLY true manual-entry Shopee voucher codes (e.g. "Nhập mã NHACUAXINH",
 * ShopeeFood "SPFT2KHAOANXE0D").
 * Excludes banner-only internal promotion IDs like "Back Mã HVLPD1 / FBLPPL12 / SVIPDDVKH..."
 * which must be claimed via the Shopee banner button ("Lưu mã tại...") and fail if typed manually.
 */
export function extractVoucherCodes(text: string): string[] {
  const found = new Set<string>();
  const isBannerSaveOnly =
    /(?:mã\s+lưu\s+tại|lưu\s+mã\s+tại|tại\s+banner)/i.test(text) &&
    !/nhập\s+mã/i.test(text);

  // Pattern 1: Explicit manual-entry codes ("Nhập mã CODE", "Dùng mã CODE", "Áp mã shop: CODE", "Code: CODE")
  const manualRegex =
    /(?:nhập\s+mã|dùng\s+mã|áp\s+mã\s+shop|mã\s+shop|code)\s*:?\s*([A-Z0-9]{5,24})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = manualRegex.exec(text)) !== null) {
    const raw = match[1];
    if (raw === raw.toUpperCase() && !CODE_STOPWORDS.has(raw) && /[A-Z]/.test(raw)) {
      found.add(raw);
    }
  }

  // Pattern 1b: Pure standalone 1-line code drop (e.g. "NHACUAXINH" posted at 17:00:41 right before the full post)
  const trimmed = text.trim();
  if (
    /^[A-Z0-9]{5,24}$/.test(trimmed) &&
    /[A-Z]/.test(trimmed) &&
    !CODE_STOPWORDS.has(trimmed)
  ) {
    found.add(trimmed);
  }

  // Pattern 2: ShopeeFood manual codes (e.g. SPFT2KHAOANXE0D) are always manual-entry
  const spfRegex = /\b(SPF[A-Z0-9]{5,22})\b/g;
  while ((match = spfRegex.exec(text)) !== null) {
    const code = match[1];
    if (!CODE_STOPWORDS.has(code) && /\d/.test(code)) {
      found.add(code);
    }
  }

  // Pattern 3: Non-banner back codes (only if the post does NOT say "Lưu mã tại / tại banner")
  if (!isBannerSaveOnly) {
    const backRegex = /(?:back\s+mã)\s*:?\s*([A-Z0-9]{5,24})\b/gi;
    while ((match = backRegex.exec(text)) !== null) {
      const raw = match[1];
      if (raw === raw.toUpperCase() && !CODE_STOPWORDS.has(raw) && /[A-Z]/.test(raw)) {
        found.add(raw);
      }
    }
  }

  return Array.from(found).slice(0, 6);
}

/** Extracts "Đã dùng 96%" -> 96 if present. */
export function extractUsedPercent(text: string): number | null {
  const m = text.match(/đã\s+dùng\s+(\d{1,3})\s*%/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

export function classifyVoucherPost(rawText: string, hasBackCode: boolean): LiveVoucherCategory {
  const lower = rawText.toLowerCase();
  if (
    hasBackCode ||
    /(?:^|\s)back\s+mã/i.test(rawText) ||
    /lẹ\s+back\s+mã/i.test(lower) ||
    /^⏰\s*\d{1,2}:\d{2}/.test(rawText.trim())
  ) {
    return "back";
  }
  if (/(?:^|\s)#d(?:\s|$)/i.test(rawText)) {
    return "deal";
  }
  if (
    /(?:^|\s)#m(?:\s|$)/i.test(rawText) ||
    /nhập\s+mã|lưu\s+mã|soạn\s+đơn|shopee\s+\d{1,2}h|kho\s+voucher/i.test(lower)
  ) {
    return "voucher";
  }
  return "deal";
}

function labelForCleanShopeeUrl(cleanUrl: string, contextHint = ""): { label: string; isProduct: boolean } {
  const lowerUrl = cleanUrl.toLowerCase();
  const lowerHint = contextHint.toLowerCase();

  if (/\/product\/\d+\/\d+/.test(lowerUrl) || /-i\.\d+\.\d+/.test(lowerUrl)) {
    return { label: "Săn sản phẩm", isProduct: true };
  }
  if (lowerUrl.includes("/user/voucher-wallet")) {
    return { label: "Mở Kho Voucher", isProduct: false };
  }
  if (lowerUrl.includes("/search") && lowerUrl.includes("promotionid=")) {
    return { label: "Xem list áp mã", isProduct: false };
  }
  if (lowerUrl.includes("/m/goi-shopeevip")) {
    return { label: "Lưu mã ShopeeVIP", isProduct: false };
  }
  if (lowerUrl.includes("/m/kol-affiliate")) {
    return { label: "Lưu mã IG / FB", isProduct: false };
  }
  if (lowerUrl.includes("/m/taphoasans")) {
    return { label: "Lưu mã Bách Hóa", isProduct: false };
  }
  if (lowerUrl.includes("/m/shopeehangviet")) {
    return { label: "Lưu mã Hàng Việt", isProduct: false };
  }
  if (lowerHint.includes("áp list") || lowerHint.includes("list")) {
    return { label: "Xem list áp mã", isProduct: false };
  }
  if (lowerHint.includes("nhập mã")) {
    return { label: "Nhập mã ngay", isProduct: false };
  }
  if (lowerHint.includes("lưu mã") || lowerHint.includes("áp kèm") || lowerHint.includes("áp mã")) {
    return { label: "Lưu mã áp kèm", isProduct: false };
  }
  return { label: "Lưu mã ngay", isProduct: false };
}

/** Strips third-party links, hashtags, and branding lines to produce crisp DealHoàn copy. */
export function cleanVoucherBody(rawText: string): { title: string; body: string } {
  const rawLines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim());

  const kept: string[] = [];
  for (let line of rawLines) {
    if (!line) continue;
    if (COMPETITOR_LINE_PATTERNS.some((rx) => rx.test(line))) continue;

    // Strip internal hashtags like #m, #d, #lan, #ly
    line = line.replace(/(?:^|\s)#[a-z0-9_]{1,16}\b/gi, " ").trim();
    // Strip raw URLs (buttons already render clean DealHoàn tracked actions)
    line = line.replace(/https?:\/\/[^\s]+/gi, "").trim();
    // Clean dangling colons / arrows after stripping URL
    line = line.replace(/(?:tại|tại đây|ở đây|link)\s*:?\s*$/i, "").trim();
    line = line.replace(/^(?:👉|►|⚠️️?|🔥)?\s*(?:mã lưu|lưu mã|nhập mã|áp list)\s*:?\s*$/i, "").trim();
    line = line.replace(/\s+/g, " ").trim();

    if (!line || /^[:\-–—•►👉🔥⭐⚠️]+$/.test(line)) continue;
    kept.push(line);
  }

  if (kept.length === 0) {
    return { title: "Ưu đãi Shopee mới", body: "" };
  }

  // Strip leading "⏰ 15:00:08:" from title since UI renders exact timestamp cleanly
  const firstClean = kept[0]
    .replace(/^⏰\s*\d{1,2}:\d{2}(?::\d{2})?\s*:?\s*/i, "")
    .trim();

  const title = (firstClean || kept[0]).slice(0, 140);
  const rest = kept.slice(1).join("\n").slice(0, 1200);
  return { title, body: rest };
}

export type RawTelegramMessage = {
  id: string;
  sourceChannel: string;
  messageId: number;
  rawText: string;
  rawLinks: string[];
  imageUrl: string | null;
  postedAt: string;
};

/** Parses raw message blocks from a Telegram `https://t.me/s/<channel>` HTML document. */
export function parseTelegramChannelHtml(html: string, channel: string): RawTelegramMessage[] {
  const blocks = html.split("tgme_widget_message_wrap").slice(1);
  const results: RawTelegramMessage[] = [];

  for (const block of blocks) {
    const postMatch = block.match(/data-post="([^"]+)"/);
    if (!postMatch?.[1]) continue;
    const postId = postMatch[1].trim();
    const msgIdNum = Number(postId.split("/").pop());
    if (!Number.isFinite(msgIdNum) || msgIdNum <= 0) continue;

    const timeMatch = block.match(/datetime="([^"]+)"/);
    const postedAt = timeMatch?.[1] || new Date().toISOString();

    const textMatch = block.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch?.[1]) continue;

    const innerHtml = textMatch[1];
    const hrefLinks = Array.from(innerHtml.matchAll(/href="([^"]+)"/g))
      .map((m) => decodeHtmlEntities(m[1]))
      .filter((u) => u.startsWith("http://") || u.startsWith("https://"));

    const rawText = decodeHtmlEntities(
      innerHtml
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
    ).trim();

    if (!rawText) continue;

    const photoMatch = block.match(
      /tgme_widget_message_photo_wrap[^>]*style="[^"]*url\('([^']+)'\)/i
    );
    const imageUrl = photoMatch?.[1] ? decodeHtmlEntities(photoMatch[1]) : null;

    // Also pick up any plain-text URLs not inside <a> tags
    const textUrls = Array.from(rawText.matchAll(/https?:\/\/[^\s<>"'`]+/gi)).map((m) =>
      m[0].replace(/[.,;!?)"'\]>]+$/, "")
    );
    const rawLinks = Array.from(new Set([...hrefLinks, ...textUrls]));

    results.push({
      id: postId,
      sourceChannel: channel,
      messageId: msgIdNum,
      rawText,
      rawLinks,
      imageUrl,
      postedAt,
    });
  }

  return results;
}

/**
 * Transforms a raw parsed Telegram message into a clean white-labeled DealHoàn voucher post
 * with resolved canonical Shopee URLs (ready for per-user affiliate tracking).
 */
export async function normalizeTelegramMessage(
  raw: RawTelegramMessage,
  options?: { fetcher?: typeof fetch }
): Promise<LiveVoucherPost | null> {
  // Filter to candidate deal/voucher URLs (exclude competitor site/group links)
  const candidateLinks = raw.rawLinks.filter((u) => !isCompetitorDomain(u));
  const codes = extractVoucherCodes(raw.rawText);

  // Skip admin chatter posts that contain neither a deal link nor a voucher code
  if (candidateLinks.length === 0 && codes.length === 0) {
    return null;
  }

  // Resolve up to 6 unique shortlinks in parallel (keeps long roundup posts fast)
  const uniqueShortlinks = Array.from(new Set(candidateLinks)).slice(0, 6);
  const resolvedPairs = await Promise.all(
    uniqueShortlinks.map(async (shortUrl) => {
      const cleanUrl = await resolveVoucherShortlink(shortUrl, options);
      if (!cleanUrl) return null;
      // Find nearby line context for a better Vietnamese button label
      const lineWithUrl =
        raw.rawText
          .split("\n")
          .find((l) => l.includes(shortUrl)) || raw.rawText.slice(0, 120);
      const { label, isProduct } = labelForCleanShopeeUrl(cleanUrl, lineWithUrl);
      return { label, cleanShopeeUrl: cleanUrl, isProduct };
    })
  );

  // Deduplicate resolved Shopee URLs within the same post
  const seenUrls = new Set<string>();
  const links: LiveVoucherLink[] = [];
  for (const item of resolvedPairs) {
    if (!item || seenUrls.has(item.cleanShopeeUrl)) continue;
    seenUrls.add(item.cleanShopeeUrl);
    links.push(item);
  }

  // If post had links but none resolved to a valid Shopee URL and there are no codes, skip it
  if (links.length === 0 && codes.length === 0) {
    return null;
  }

  // If a post has codes but no resolved link, default to Shopee Voucher Wallet so user can apply immediately
  if (links.length === 0 && codes.length > 0) {
    links.push({
      label: "Mở Kho Voucher",
      cleanShopeeUrl: "https://shopee.vn/user/voucher-wallet",
      isProduct: false,
    });
  }

  const usedPercent = extractUsedPercent(raw.rawText);
  const isStandaloneCodeDrop = /^[A-Z0-9]{5,24}$/.test(raw.rawText.trim());
  const category = classifyVoucherPost(
    raw.rawText,
    isStandaloneCodeDrop || (codes.length > 0 && /back/i.test(raw.rawText))
  );
  const cleaned = cleanVoucherBody(raw.rawText);
  const title = isStandaloneCodeDrop
    ? `Mã nhập tay mới: ${codes[0]}`
    : cleaned.title;
  const body = isStandaloneCodeDrop ? "" : cleaned.body;

  return {
    id: raw.id,
    sourceChannel: raw.sourceChannel,
    messageId: raw.messageId,
    category,
    title,
    body,
    codes,
    usedPercent,
    links,
    imageUrl: raw.imageUrl,
    postedAt: raw.postedAt,
    syncedAt: new Date().toISOString(),
  };
}

export type FetchChannelResult = {
  channel: string;
  posts: LiveVoucherPost[];
  rawCount: number;
  maxMessageId: number;
  rateLimited: boolean;
  error?: string;
};

/**
 * Fetches latest posts from one public Telegram channel (`https://t.me/s/<channel>`).
 * Pass `afterMessageId` during 1s burst polling to skip already-processed posts in 0ms!
 */
export async function fetchTelegramChannelVouchers(
  channel: string,
  options?: {
    afterMessageId?: number;
    fetcher?: typeof fetch;
  }
): Promise<FetchChannelResult> {
  const fetcher = options?.fetcher ?? fetch;
  const url = `https://t.me/s/${encodeURIComponent(channel)}`;

  try {
    const res = await fetcher(url, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (res.status === 429) {
      return {
        channel,
        posts: [],
        rawCount: 0,
        maxMessageId: options?.afterMessageId ?? 0,
        rateLimited: true,
        error: "HTTP 429 rate limited",
      };
    }

    if (!res.ok) {
      return {
        channel,
        posts: [],
        rawCount: 0,
        maxMessageId: options?.afterMessageId ?? 0,
        rateLimited: false,
        error: `HTTP ${res.status}`,
      };
    }

    const html = await res.text();
    const rawMessages = parseTelegramChannelHtml(html, channel);
    const maxMessageId = rawMessages.reduce(
      (max, m) => (m.messageId > max ? m.messageId : max),
      options?.afterMessageId ?? 0
    );

    const freshMessages =
      options?.afterMessageId && options.afterMessageId > 0
        ? rawMessages.filter((m) => m.messageId > options.afterMessageId!)
        : rawMessages;

    if (freshMessages.length === 0) {
      return {
        channel,
        posts: [],
        rawCount: rawMessages.length,
        maxMessageId,
        rateLimited: false,
      };
    }

    const normalized = await Promise.all(
      freshMessages.map((msg) => normalizeTelegramMessage(msg, { fetcher }))
    );

    const posts = normalized
      .filter((p): p is LiveVoucherPost => p !== null)
      .sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));

    return {
      channel,
      posts,
      rawCount: rawMessages.length,
      maxMessageId,
      rateLimited: false,
    };
  } catch (err) {
    return {
      channel,
      posts: [],
      rawCount: 0,
      maxMessageId: options?.afterMessageId ?? 0,
      rateLimited: false,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}
