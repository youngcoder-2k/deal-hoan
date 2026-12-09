import type { Metadata } from "next";

/**
 * Resolves the canonical production origin without apex->www redirects.
 * `https://dealhoan.com` returns HTTP 308 -> `https://www.dealhoan.com`, which breaks
 * Zalo / Facebook OG image previews and wastes crawl budget if used in canonical/og:image tags.
 */
export function getCanonicalSiteUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.dealhoan.com")
    .trim()
    .replace(/\/+$/, "");

  try {
    const parsed = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    if (parsed.hostname.toLowerCase() === "dealhoan.com") {
      parsed.hostname = "www.dealhoan.com";
      parsed.protocol = "https:";
    }
    return parsed.origin;
  } catch {
    return "https://www.dealhoan.com";
  }
}

export const SITE_URL = getCanonicalSiteUrl();
export const SITE_NAME = "DealHoàn";
export const OG_IMAGE_PATH = "/og-dealhoan.jpg";
export const OG_IMAGE_URL = `${SITE_URL}${OG_IMAGE_PATH}`;

export const DEFAULT_OG_IMAGE = {
  url: OG_IMAGE_URL,
  secureUrl: OG_IMAGE_URL,
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "DealHoàn — Hoàn tiền Shopee, ShopeeFood, Lazada, TikTok Shop & Săn Deal 1K",
} as const;

export const DEFAULT_SEO_KEYWORDS = [
  "hoàn tiền Shopee",
  "cashback Shopee",
  "hoàn tiền ShopeeFood",
  "hoàn tiền Lazada",
  "hoàn tiền TikTok Shop",
  "săn deal 1K Shopee",
  "săn deal Flash Sale Shopee",
  "mã giảm giá Shopee",
  "mã back Shopee",
  "DealHoàn",
];

/**
 * Builds consistent SEO + Open Graph + Twitter metadata for any page so child routes
 * never accidentally drop `og:image`, `og:image:secure_url`, or `twitter:image` (critical for Zalo/Facebook).
 */
export function buildPageMetadata(options: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  keywords?: string[];
  noIndex?: boolean;
}): Metadata {
  const normalizedPath = options.path.startsWith("/") ? options.path : `/${options.path}`;
  const canonicalUrl = normalizedPath === "/" ? `${SITE_URL}/` : `${SITE_URL}${normalizedPath}`;
  const fullTitle = options.title.includes(SITE_NAME)
    ? options.title
    : `${options.title} | ${SITE_NAME}`;

  return {
    title: options.title,
    description: options.description,
    ...(options.keywords ? { keywords: options.keywords } : {}),
    alternates: {
      canonical: normalizedPath,
    },
    ...(options.noIndex
      ? {
          robots: {
            index: false,
            follow: false,
            googleBot: { index: false, follow: false },
          },
        }
      : {}),
    openGraph: {
      type: options.type ?? "website",
      locale: "vi_VN",
      siteName: SITE_NAME,
      url: canonicalUrl,
      title: fullTitle,
      description: options.description,
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: options.description,
      images: [OG_IMAGE_URL],
    },
  };
}
