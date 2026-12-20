import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import ScrollToTop from "@/app/components/scroll-to-top";
import ChristmasMusicPlayer from "@/app/components/christmas-music-player";
import SupportChatWidget from "@/app/components/support-chat-widget";
import SecurityShield from "@/app/components/security-shield";
import ServiceWorkerRegister from "@/app/components/sw-register";
import InAppBrowserGuard from "@/app/components/in-app-browser-guard";
import ReferralTracker from "@/app/components/referral-tracker";
import { SiteChrome } from "@/app/components/site-chrome";
import { SiteThemeProvider } from "@/app/components/site-theme-provider";
import { SITE_CONTACT } from "@/lib/content/contact";
import { activeSiteThemeSettings, themedMetadata } from "@/lib/seo/themed-metadata";
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_SEO_KEYWORDS,
  OG_IMAGE_URL,
  SITE_NAME,
  SITE_URL,
} from "@/lib/seo/site";
import "./globals.css";
import "./themes/christmas.css";

const beVietnamPro = Be_Vietnam_Pro({
  variable: "--font-app",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#faf3ef",
};

const DEFAULT_TITLE =
  "DealHoàn — Hoàn tiền Shopee, ShopeeFood, TikTok Shop, Lazada & Săn Deal 1K";
const DEFAULT_DESCRIPTION =
  "Dán link kiểm tra tiền hoàn trước khi mua trên Shopee, ShopeeFood, TikTok Shop và Lazada. Săn deal Flash Sale 1K/9K, mã giảm giá cập nhật liên tục, rút tiền miễn phí từ 10.000đ.";

export function generateMetadata() {
  return themedMetadata(baseMetadata);
}

const baseMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: "%s | DealHoàn",
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: DEFAULT_SEO_KEYWORDS,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "shopping",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    url: `${SITE_URL}/`,
    siteName: SITE_NAME,
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    images: [OG_IMAGE_URL],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: SITE_NAME,
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icon.png", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      { url: "/apple-icon.png" },
    ],
  },
};

const siteGraphJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/brand/deal-hoan-mark.png`,
        width: 512,
        height: 512,
      },
      image: OG_IMAGE_URL,
      sameAs: [SITE_CONTACT.facebookUrl],
      contactPoint: [
        {
          "@type": "ContactPoint",
          telephone: SITE_CONTACT.hotlineInternational,
          contactType: "customer support",
          areaServed: "VN",
          availableLanguage: ["Vietnamese"],
        },
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      inLanguage: "vi-VN",
      publisher: { "@id": `${SITE_URL}/#organization` },
      potentialAction: {
        "@type": "SearchAction",
        target: `${SITE_URL}/san-deal?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#webapp`,
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: "ShoppingApplication",
      operatingSystem: "Web, iOS, Android",
      inLanguage: "vi-VN",
      description: DEFAULT_DESCRIPTION,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "VND",
      },
    },
  ],
};

const scrollResetScript = `try{if("scrollRestoration"in history){history.scrollRestoration="manual";}var n=performance.getEntriesByType&&performance.getEntriesByType("navigation")[0];var r=n&&n.type==="reload";if(!location.hash||r){if(r&&location.hash){history.replaceState(null,"",location.pathname+location.search);}window.scrollTo({top:0,left:0,behavior:"instant"});document.documentElement.scrollTop=0;}}catch(e){}`;

const themeInitScript = `try{var p=location.pathname||"";if(p==="/admin"||p.indexOf("/admin/")===0){document.documentElement.dataset.siteTheme="default";}else{var q=new URLSearchParams(location.search).get("theme");if(q){var v=q.trim().toLowerCase();if(v==="default"||v==="normal"||v==="standard"){document.documentElement.dataset.siteTheme="default";}else if(v==="christmas"||v==="xmas"||v==="noel"||v==="giang-sinh"){document.documentElement.dataset.siteTheme="christmas";}}}}catch(e){}`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const siteThemeSettings = await activeSiteThemeSettings();
  const activeTheme = siteThemeSettings.activeTheme;

  return (
    <html
      lang="vi"
      data-site-theme={activeTheme}
      suppressHydrationWarning
      className={`${beVietnamPro.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: scrollResetScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(siteGraphJsonLd) }}
        />
        <SiteThemeProvider
          initialTheme={activeTheme}
          initialMusic={siteThemeSettings.music}
        >
          <ReferralTracker />
          <InAppBrowserGuard />
          <SiteChrome>{children}</SiteChrome>
          <ScrollToTop />
          <ChristmasMusicPlayer />
          <SupportChatWidget />
          <SecurityShield />
          <ServiceWorkerRegister />
        </SiteThemeProvider>
      </body>
    </html>
  );
}
